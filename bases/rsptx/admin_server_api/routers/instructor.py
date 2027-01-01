from fastapi import (
    APIRouter,
    Form,
    HTTPException,
    Depends,
    Request,
    status,
    UploadFile,
    File,
)
from fastapi.responses import (
    HTMLResponse,
    JSONResponse,
)
from pydantic import BaseModel
import csv
import re
from io import StringIO

# Local application imports
# -------------------------

from rsptx.db.crud import (
    term_start_utc,
    create_assignment,
    create_assignment_question,
    create_course_instructor,
    create_course,
    course_attr_is_true,
    create_course_attribute,
    create_instructor_course_entry,
    create_invoice_request,
    create_lti1p1_config,
    create_membership,
    create_user_course_entry,
    delete_course_completely,
    delete_course_instructor,
    delete_lti_course,
    delete_user_course_entry,
    fetch_all_course_attributes,
    fetch_assignment_questions,
    fetch_lti1p1_config,
    fetch_available_students_for_instructor_add,
    fetch_base_course,
    fetch_course,
    fetch_courses_for_user,
    fetch_group,
    fetch_library_book,
    fetch_library_books,
    fetch_membership,
    fetch_one_assignment,
    fetch_recently_active_students,
    fetch_question,
    fetch_timed_assessments,
    fetch_users_for_course,
    import_assignment,
    import_course_assignments,
    reset_student_assessment,
    search_assignments,
    search_shareable_courses,
    update_course_settings,
    update_question,
    update_user,
)
from rsptx.auth.session import auth_manager
from rsptx.auth.email import send_welcome_email
from rsptx.templates import get_shared_templates
from rsptx.validation.fields import (
    clean_text,
    validate_password,
    validate_text_field,
)
from rsptx.validation.schemas import AssignmentsSearchRequest
from rsptx.configuration import settings
from rsptx.endpoint_validators import with_course, instructor_role_required
from rsptx.logging import rslogger
from rsptx.db.crud.user import create_user, fetch_user
from rsptx.db.models import (
    AssignmentQuestionValidator,
    AssignmentValidator,
    AuthUserValidator,
    CoursesValidator,
)
from rsptx.response_helpers.core import canonical_utcnow, make_json_response
import datetime
from typing import Optional

# Routing
# =======
# See `APIRouter config` for an explanation of this approach.
router = APIRouter(
    prefix="/instructor",
    tags=["instructor"],
)

# A course name becomes part of a URL path, so it is restricted to the same
# characters rsmanage enforces. A name with spaces used to be accepted here and
# produced a course whose pages would not render.
COURSE_NAME_RE = re.compile(r"^[A-Za-z0-9_-]+$")

rslogger.info("Registering instructor API routes")


@router.get("/foo")
async def foo(
    request: Request,
    response_class=JSONResponse,
):
    """
    A simple test endpoint to verify the instructor API is working.
    """
    rslogger.info("Instructor API foo endpoint called")
    rslogger.debug(f"Request.state.user: {request.state.user}")
    if not request.state.user:
        rslogger.warning("No user found in request state")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )
    return JSONResponse(content={"message": "Instructor API is working!"})


@router.get("/menu")
@instructor_role_required()
@with_course()
async def get_instructor_menu(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the main instructor menu dashboard.
    """
    rslogger.info(f"Rendering instructor menu for course: {course.course_name}")
    templates = get_shared_templates()
    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
    }

    return templates.TemplateResponse(request, "admin/instructor/menu.html", context)


# The windows offered on the Students Online page, in minutes, with their labels.
ONLINE_WINDOWS = {
    15: "Last 15 minutes",
    60: "Last hour",
    240: "Last 4 hours",
    1440: "Last 24 hours",
    10080: "Last 7 days",
}
DEFAULT_ONLINE_WINDOW = 15


def _time_ago(then: datetime.datetime, now: datetime.datetime) -> str:
    """Describe how long ago ``then`` was, e.g. ``"12 min ago"``."""
    minutes = int((now - then).total_seconds() // 60)
    if minutes < 1:
        return "just now"
    if minutes < 60:
        return f"{minutes} min ago"
    hours = minutes // 60
    if hours < 24:
        return f"{hours} hr ago"
    days = hours // 24
    return f"{days} day{'s' if days != 1 else ''} ago"


@router.get("/students_online")
@instructor_role_required()
@with_course()
async def get_students_online(
    request: Request,
    minutes: int = DEFAULT_ONLINE_WINDOW,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    List the students who have been active in the course recently.

    ``minutes`` picks the window; anything not in ``ONLINE_WINDOWS`` falls back
    to the default.
    """
    if minutes not in ONLINE_WINDOWS:
        minutes = DEFAULT_ONLINE_WINDOW
    now = canonical_utcnow()
    students = await fetch_recently_active_students(
        course.id, now - datetime.timedelta(minutes=minutes)
    )
    for student in students:
        student["ago"] = _time_ago(student["last_access"], now)

    templates = get_shared_templates()
    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "students": students,
        "minutes": minutes,
        "windows": ONLINE_WINDOWS,
        "settings": settings,
    }
    return templates.TemplateResponse(
        request, "admin/instructor/students_online.html", context
    )


@router.get("/manage_students")
@instructor_role_required()
@with_course()
async def get_manage_students(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the student management interface.
    """
    templates = get_shared_templates()

    # Get all students in the course
    students = {}  # This would normally be populated from the database
    students = await fetch_users_for_course(course.course_name)

    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "students": students,
        "settings": settings,
    }

    return templates.TemplateResponse(
        request, "admin/instructor/manage_students.html", context
    )


# A course with more assignments than this gets its list truncated rather than
# paginated: picking one out of a list this long is not what the page is for,
# and "copy all" does not care how many there are. Capped at the search
# request's own ``limit`` ceiling, which rejects anything larger.
MAX_SOURCE_ASSIGNMENTS = 100


@router.get("/copy_assignments")
@instructor_role_required()
@with_course()
async def get_copy_assignments(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the copy assignments interface.

    The source course is chosen through ``/shareable_courses`` rather than a
    dropdown rendered here: the page can now copy from any course that shares
    something, which is far too many to put in a ``<select>``. What is still
    rendered server-side is the book's own course, so the official assignments
    for this book are the first thing on screen instead of a search away.
    """
    templates = get_shared_templates()

    base_course = await fetch_base_course(course.base_course)

    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "base_course": base_course,
        "settings": settings,
    }

    return templates.TemplateResponse(
        request, "admin/instructor/copy_assignments.html", context
    )


@router.get("/shareable_courses")
@instructor_role_required()
@with_course()
async def get_shareable_courses(
    request: Request,
    search: str = "",
    only_my_courses: bool = False,
    use_base_course: bool = False,
    page: int = 0,
    limit: int = 20,
    user=Depends(auth_manager),
    course=None,
):
    """
    Courses holding assignments this instructor may copy.

    Backs the source-course picker on the Copy Assignments page. Shares one
    implementation with the assignment server's endpoint of the same name, so
    the two surfaces cannot drift on what counts as shareable.
    """
    try:
        result = await search_shareable_courses(
            user_id=user.id,
            search=search,
            base_course=course.base_course if use_base_course else None,
            prefer_base_course=course.base_course,
            only_my_courses=only_my_courses,
            exclude_course_id=course.id,
            page=page,
            limit=min(max(limit, 1), 100),
        )
    except Exception as e:
        rslogger.error(f"Error listing shareable courses: {e}")
        return JSONResponse(
            status_code=500,
            content={"message": "Could not load courses"},
        )

    return JSONResponse(content=result)


@router.get("/source_assignments")
@instructor_role_required()
@with_course()
async def get_source_assignments(
    request: Request,
    course_name: str,
    user=Depends(auth_manager),
    course=None,
):
    """
    List the assignments for a course the instructor may copy from.

    Used by the Copy Assignments page once a source course is picked. Runs the
    same visibility rules as the assignment browser rather than its own, so a
    course cannot expose more through this page than through that one: an
    assignment shows up when its owner shared it, when it belongs to a book, or
    when the caller already instructs the course.

    Each row says whether it is already in the caller's course, so bulk copying
    can report what it will pass over before the instructor commits to it.
    """
    source_course = await fetch_course(course_name)
    if not source_course:
        return JSONResponse(
            status_code=404,
            content={"message": "Source course not found"},
        )

    if source_course.id == course.id:
        return JSONResponse(
            status_code=400,
            content={"message": "That is the course you are copying into"},
        )

    criteria = AssignmentsSearchRequest(
        page=0,
        limit=MAX_SOURCE_ASSIGNMENTS,
        sorting={"field": "name", "order": 1},
        filters={"course_name": {"value": course_name, "matchMode": "equals"}},
    )
    result = await search_assignments(
        criteria,
        user_id=user.id,
        exclude_course_id=course.id,
        target_course_id=course.id,
    )

    # The book build regenerates these from the book's own markup, so a copy
    # starts drifting the moment the book does. Bulk import leaves them out for
    # the same reason; listing them here would offer something it will not take.
    assignments = [
        {
            "id": a["id"],
            "name": a["name"],
            "question_count": a["question_count"],
            "is_official": a["is_official"],
            "already_imported": a["already_imported"],
            "imported_as": a["imported_as"],
        }
        for a in result["assignments"]
    ]

    return JSONResponse(
        content={
            "assignments": assignments,
            "is_official": source_course.course_name == source_course.base_course,
            "truncated": result["pagination"]["total"] > len(assignments),
        }
    )


# TA Management endpoints
@router.post("/add_ta")
@instructor_role_required()
@with_course()
async def add_ta(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Add a student as a teaching assistant for the course.
    Expects JSON body with student_id.
    """
    try:
        data = await request.json()
        student_id = data.get("student_id")

        if not student_id:
            return JSONResponse(
                status_code=400,
                content={"success": False, "message": "student_id is required"},
            )

        # Verify the student exists and is enrolled in the course
        students = await fetch_users_for_course(course.course_name)
        student_exists = any(s.id == int(student_id) for s in students)

        if not student_exists:
            return JSONResponse(
                status_code=400,
                content={"success": False, "message": "Student not found in course"},
            )

        # Add the student as an instructor
        await create_instructor_course_entry(int(student_id), course.id)

        return JSONResponse(
            content={
                "success": True,
                "message": "Teaching Assistant added successfully",
            }
        )

    except Exception as e:
        rslogger.error(f"Error adding TA: {e}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "Internal server error"},
        )


@router.post("/remove_ta")
@instructor_role_required()
@with_course()
async def remove_ta(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Remove a teaching assistant from the course.
    Expects JSON body with instructor_id.
    """
    try:
        data = await request.json()
        instructor_id = data.get("instructor_id")

        if not instructor_id:
            return JSONResponse(
                status_code=400,
                content={"success": False, "message": "instructor_id is required"},
            )

        await delete_course_instructor(course.id, int(instructor_id))

        return JSONResponse(
            content={
                "success": True,
                "message": "Teaching Assistant removed successfully",
            }
        )

    except Exception as e:
        rslogger.error(f"Error removing TA: {e}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "Internal server error"},
        )


# Course Settings endpoint
@router.post("/update_course_setting")
@instructor_role_required()
@with_course()
async def update_course_setting(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Update a course setting/attribute.
    Expects JSON body with setting and value.
    """
    try:
        data = await request.json()
        setting = data.get("setting")
        value = data.get("value")

        if not setting or value is None:
            return JSONResponse(
                status_code=400,
                content={"success": False, "message": "setting and value are required"},
            )

        try:
            await update_course_settings(course.id, setting, value)
        except ValueError:
            return JSONResponse(
                status_code=400,
                content={
                    "success": False,
                    "message": "Invalid date format",
                },
            )

        return JSONResponse(
            content={"success": True, "message": "Setting updated successfully"}
        )

    except Exception as e:
        rslogger.error(f"Error updating course setting: {e}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "Internal server error"},
        )


@router.get("/course_settings")
@instructor_role_required()
@with_course()
async def get_course_settings(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the course settings interface.
    """
    templates = get_shared_templates()

    # Get all course attributes
    course_attrs = await fetch_all_course_attributes(course.id)

    # Format the start date for display
    start_date = ""
    if course.term_start_date:
        start_date = course.term_start_date.strftime("%Y-%m-%d")

    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
        "start_date": start_date,
        "downloads_enabled": (
            str(course.downloads_enabled).lower()
            if course.downloads_enabled is not None
            else "false"
        ),
        "allow_pairs": (
            str(course.allow_pairs).lower()
            if course.allow_pairs is not None
            else "false"
        ),
        "enable_compare_me": course_attrs.get("enable_compare_me", "false"),
        "ac_autocomplete": course_attrs.get("ac_autocomplete", "on_request"),
        "show_points": course_attrs.get("show_points") == "true",
        "groupsize": course_attrs.get("groupsize", "3"),
        "enable_async_llm_modes": course_attrs.get("enable_async_llm_modes", "false"),
        "enable_async_conditions": course_attrs.get("enable_async_conditions", "false"),
        "use_pretext_student_pages": str(
            course_attr_is_true(course_attrs, "use_pretext_student_pages", default=True)
        ).lower(),
        "sharing_description": course_attrs.get("sharing_description", ""),
        "share_assignments": course_attrs.get("share_assignments", "false"),
    }

    return templates.TemplateResponse(
        request, "admin/instructor/course_settings.html", context
    )


@router.get("/lti_config")
@instructor_role_required()
@with_course()
async def get_lti_config(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the LTI integration configuration page.  Handles LTI 1.1 key/secret
    management (the LTI 1.3 pieces are configured elsewhere and are only surfaced
    here for informational purposes and to allow removing an association).
    """
    templates = get_shared_templates()

    lti_key = await fetch_lti1p1_config(course.id)
    course_attrs = await fetch_all_course_attributes(course.id)

    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
        "consumer": lti_key.consumer if lti_key else "",
        "secret": lti_key.secret if lti_key else "",
        "ignore_lti_dates": course_attrs.get("ignore_lti_dates") == "true",
        "no_lti_auto_grade_update": course_attrs.get("no_lti_auto_grade_update")
        == "true",
    }

    return templates.TemplateResponse(
        request, "admin/instructor/lti_config.html", context
    )


@router.post("/create_lti_keys")
@instructor_role_required()
@with_course()
async def post_create_lti_keys(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Generate an LTI 1.1 consumer key and secret for this course and store them.
    Triggered from the LTI configuration page.
    """
    existing = await fetch_lti1p1_config(course.id)
    if existing:
        return JSONResponse(
            content={"consumer": existing.consumer, "secret": existing.secret}
        )

    lti_key = await create_lti1p1_config(course.course_name, course.id)
    return JSONResponse(
        content={"consumer": lti_key.consumer, "secret": lti_key.secret}
    )


@router.post("/delete_lti_keys")
@instructor_role_required()
@with_course()
async def post_delete_lti_keys(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Remove the LTI 1.1 consumer key and secret for this course.
    Triggered from the LTI configuration page.
    """
    if await fetch_lti1p1_config(course.id):
        await delete_lti_course(course.id)
    return make_json_response(status=status.HTTP_200_OK, detail={"status": "success"})


# Assessment Reset Model
class AssessmentResetRequest(BaseModel):
    student_username: str
    assessment_name: str


@router.get("/assessment_reset")
@instructor_role_required()
@with_course()
async def get_assessment_reset(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the assessment reset interface.
    """
    templates = get_shared_templates()

    # Get all students in the course
    students = await fetch_users_for_course(course.course_name)

    # Get all timed assessments for the course
    assessment_tuples = await fetch_timed_assessments(course.id)
    assessments = [
        {"name": name, "description": desc} for name, desc in assessment_tuples
    ]
    base_course = await fetch_course(course.base_course)
    assessment_tuples = await fetch_timed_assessments(base_course.id)
    assessments += [
        {"name": name, "description": desc} for name, desc in assessment_tuples
    ]
    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "students": students,
        "assessments": assessments,
        "settings": settings,
    }

    return templates.TemplateResponse(
        request, "admin/instructor/assessment_reset.html", context
    )


@router.post("/reset_assessment")
@instructor_role_required()
@with_course()
async def post_reset_assessment(
    request: Request,
    reset_data: AssessmentResetRequest,
    user=Depends(auth_manager),
    course=None,
):
    """
    Handle the actual assessment reset operation.
    """
    try:
        # Perform the reset operation
        success = await reset_student_assessment(
            reset_data.student_username, reset_data.assessment_name, course.course_name
        )

        if success:
            return JSONResponse(
                content={
                    "success": True,
                    "message": f"Successfully reset assessment '{reset_data.assessment_name}' for student '{reset_data.student_username}'",
                }
            )
        else:
            return JSONResponse(
                status_code=500,
                content={
                    "success": False,
                    "message": "Failed to reset assessment. Please check the logs for details.",
                },
            )

    except Exception as e:
        rslogger.error(f"Error in reset_assessment endpoint: {e}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": f"An error occurred: {str(e)}"},
        )


# Course Deletion Model
class CourseDeleteRequest(BaseModel):
    course_name: str
    confirmed: bool


@router.get("/course_delete")
@instructor_role_required()
@with_course()
async def get_course_delete(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the course deletion interface.
    """
    try:
        # Get student count for the course
        students = await fetch_users_for_course(course.course_name)
        student_count = len(students) if students else 0

        rslogger.info(
            f"Rendering course deletion page for course: {course.course_name}"
        )
        templates = get_shared_templates()
        context = {
            "course": course,
            "student_count": student_count,
            "user": user,
            "request": request,
            "is_instructor": True,
            "student_page": False,
            "settings": settings,
        }

        return templates.TemplateResponse(
            request, "admin/instructor/course_delete.html", context
        )

    except Exception as e:
        rslogger.error(f"Error in get_course_delete endpoint: {e}")
        raise HTTPException(
            status_code=500, detail=f"Failed to load course deletion page: {str(e)}"
        )


@router.post("/delete_course")
@instructor_role_required()
@with_course()
async def post_delete_course(
    request: Request,
    delete_data: CourseDeleteRequest,
    user=Depends(auth_manager),
    course=None,
):
    """
    Handle the actual course deletion operation.
    """
    try:
        # Verify the course name matches
        if delete_data.course_name != course.course_name:
            return JSONResponse(
                status_code=400,
                content={
                    "success": False,
                    "message": "Course name does not match the current course",
                },
            )

        # Verify the confirmation
        if not delete_data.confirmed:
            return JSONResponse(
                status_code=400,
                content={
                    "success": False,
                    "message": "Invalid confirmation. Must be 'True'",
                },
            )

        # Perform the course deletion
        success = await delete_course_completely(course.course_name)

        if success:
            rslogger.info(f"Successfully deleted course: {course.course_name}")
            return JSONResponse(
                content={
                    "success": True,
                    "message": f"Successfully deleted course '{course.course_name}'",
                }
            )
        else:
            return JSONResponse(
                status_code=404,
                content={
                    "success": False,
                    "message": f"Course '{course.course_name}' no longer exists.",
                },
            )

    except RuntimeError as e:
        # delete_course_completely raises this when it knows why it cannot
        # proceed (base course, missing base course, ...). Safe to show.
        rslogger.error(f"Cannot delete course {course.course_name}: {e}")
        return JSONResponse(
            status_code=400,
            content={"success": False, "message": str(e)},
        )
    except Exception as e:
        # Anything else is unexpected -- log the detail, but do not echo raw
        # database errors (they contain SQL and column values) back to the page.
        rslogger.exception(f"Error in delete_course endpoint: {e}")
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "message": "Failed to delete course. The deletion was rolled back "
                "and no data was lost. Please report this to support.",
            },
        )


@router.get("/add_instructor")
@instructor_role_required()
@with_course()
async def get_add_instructor(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Render the Add Instructor page.
    """
    templates = get_shared_templates()
    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
    }
    return templates.TemplateResponse(
        request, "admin/instructor/add_instructor.html", context
    )


@router.get("/available_students")
@instructor_role_required()
@with_course()
async def get_available_students(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Return students in the course who are not instructors.
    """

    students = await fetch_available_students_for_instructor_add(course.id)
    for i in students:
        # Convert datetime objects to ISO format for JSON serialization
        if "created_on" in i:
            i["created_on"] = i["created_on"].isoformat()
        if "modified_on" in i:
            i["modified_on"] = i["modified_on"].isoformat()

    return JSONResponse(content={"students": [s for s in students]})


@router.get("/current_instructors")
@instructor_role_required()
@with_course()
async def get_current_instructors(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Return current instructors for the course.
    """
    from rsptx.db.crud import fetch_current_instructors_for_course

    instructors = await fetch_current_instructors_for_course(course.id)
    for i in instructors:
        # Convert datetime objects to ISO format for JSON serialization
        if "created_on" in i:
            i["created_on"] = i["created_on"].isoformat()
        if "modified_on" in i:
            i["modified_on"] = i["modified_on"].isoformat()

    return JSONResponse(content={"instructors": [i for i in instructors]})


@router.post("/add_instructor_user")
@instructor_role_required()
@with_course()
async def post_add_instructor(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Add a user as an instructor to the course.
    """
    data = await request.json()
    user_id = data.get("user_id")
    if not user_id:
        return JSONResponse(
            status_code=400,
            content={"success": False, "message": "Missing user_id"},
        )

    try:
        await create_course_instructor(course.id, int(user_id))
        return JSONResponse(content={"success": True})
    except Exception as e:
        rslogger.error(f"Error adding instructor: {e}")
        return JSONResponse(
            status_code=500, content={"success": False, "message": str(e)}
        )


@router.post("/remove_students")
@instructor_role_required()
@with_course()
async def remove_student(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Remove one or more students from the current course.
    Expects form data with student_id (can be a single value or a list).
    """
    templates = get_shared_templates()

    try:
        form = await request.form()
        student_ids = form.getlist("student_list")
        if not student_ids:
            context = {
                "course": course,
                "user": user,
                "request": request,
                "success": False,
                "message": "No students were selected for removal.",
                "base_course_name": course.base_course,
                "settings": settings,
            }
            return templates.TemplateResponse(
                request, "admin/instructor/remove_students_results.html", context
            )

        bc = await fetch_course(course.base_course)
        removed_students = []

        for sid in student_ids:
            student = await fetch_user(sid)
            if student:
                await delete_user_course_entry(int(student.id), course.id)
                await create_user_course_entry(int(student.id), bc.id)
                removed_students.append(f"{student.first_name} {student.last_name}")

        context = {
            "course": course,
            "user": user,
            "request": request,
            "success": True,
            "message": f"Successfully removed {len(removed_students)} student(s) from course.",
            "base_course_name": bc.course_name,
            "settings": settings,
        }
        return templates.TemplateResponse(
            request, "admin/instructor/remove_students_results.html", context
        )

    except Exception as e:
        rslogger.error(f"Error removing student(s): {e}")
        context = {
            "course": course,
            "user": user,
            "request": request,
            "success": False,
            "message": "An error occurred while removing students. Please try again.",
            "base_course_name": course.base_course,
            "settings": settings,
        }
        return templates.TemplateResponse(
            request, "admin/instructor/remove_students_results.html", context
        )


@router.post("/reset_password")
@instructor_role_required()
@with_course()
async def reset_password(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Reset a student's password. Expects JSON with 'sid' (student id) and 'password'.
    """
    try:
        data = await request.json()
        sid = data.get("sid")
        password = data.get("password")
        if not sid or not password:
            return JSONResponse(
                status_code=400,
                content={"success": False, "message": "sid and password are required"},
            )

        student = await fetch_user(sid)
        if not student:
            return JSONResponse(
                status_code=404,
                content={"success": False, "message": "Student not found"},
            )
        await update_user(student.id, {"password": password})
        return JSONResponse(
            content={"success": True, "message": "Password reset successfully."}
        )
    except Exception as e:
        rslogger.error(f"Error resetting password: {e}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "Internal server error"},
        )


@router.post("/enroll_students")
@instructor_role_required()
@with_course()
async def enroll_students(
    request: Request,
    user=Depends(auth_manager),
    students: UploadFile = File(...),
    course=None,
):
    """
    Enroll multiple students from an uploaded CSV file (multipart/form-data).
    The CSV must have columns: username,email,first_name,last_name,password,course
    """
    content = await students.read()
    try:
        csvfile = StringIO(content.decode("utf-8-sig"))
        reader = csv.reader(csvfile)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid CSV file: {e}")

    rslogger.info(f"Enrolling students for course: {course}")
    rslogger.info(f"user = {user}")
    mess = ""
    results = []
    failed = 0
    enrolled = 0
    for row in reader:
        rslogger.info(f"Processing row: {row}")
        # Spreadsheet exports routinely carry stray whitespace -- most painfully a
        # newline inside a cell, which used to be stored verbatim and then break
        # eBookConfig (and therefore every component) on the student's pages.
        row = [
            field.strip() if index != 4 else field for index, field in enumerate(row)
        ]
        if not any(row):
            # A blank line, e.g. the trailing newline at the end of the file.
            continue
        if len(row) < 6:
            results.append(
                {
                    "username": row[0] if row else "?",
                    "status": "error: missing fields in csv",
                    "category": "error",
                }
            )
            failed += 1
            continue
        if course.course_name != row[5]:
            results.append(
                {
                    "username": row[0] if row else "?",
                    "status": f"error: course mismatch, expected {course.course_name}, got {row[5]}",
                    "category": "error",
                }
            )
            failed += 1
            continue
        if len(row) > 6:
            row = row[:6]  # Only take the first 6 columns
            mess = "Row has more than 6 columns, truncating."
            rslogger.warning(f"Row has more than 6 columns, truncating: {row}")
        password_error = validate_password(row[4])
        if password_error:
            results.append(
                {
                    "username": row[0],
                    "status": f"error: {password_error}",
                    "category": "error",
                }
            )
            failed += 1
            continue
        try:
            user_data = AuthUserValidator(
                username=row[0],
                email=row[1],
                first_name=row[2],
                last_name=row[3],
                password=row[4],
                course_name=row[5],
                # Fill in other required fields with defaults or sensible values
                created_on=canonical_utcnow(),
                modified_on=canonical_utcnow(),
                registration_key="",
                reset_password_key="",
                registration_id="",
                course_id=course.id,
                active=True,
                donated=False,
                accept_tcp=False,
            )
            # Check if user exists
            temp_user = await fetch_user(user_data.username)
            if temp_user:
                if temp_user.username == row[0] and temp_user.email == row[1]:
                    # User exists, enroll in course if not already enrolled
                    user_courses = await fetch_courses_for_user(temp_user.id)
                    if any(mc.id == course.id for mc in user_courses):
                        results.append(
                            {
                                "username": user_data.username,
                                "status": "already enrolled",
                                "category": "duplicate",
                            }
                        )
                        failed += 1
                        continue
                    else:
                        await create_user_course_entry(
                            temp_user.id, course.id
                        )  # Enroll the user in the course
                    results.append(
                        {
                            "username": user_data.username,
                            "status": "enrolled existing user",
                            "category": "success",
                        }
                    )
                    enrolled += 1
                    continue
                else:
                    results.append(
                        {
                            "username": user_data.username,
                            "status": "already exists with a different email",
                            "category": "duplicate",
                        }
                    )
                    failed += 1
                    continue
            new_user = await create_user(user_data)
            await create_user_course_entry(
                new_user.id, course.id
            )  # Enroll the user in the course
            results.append(
                {
                    "username": user_data.username,
                    "status": "enrolled",
                    "category": "success",
                }
            )
            enrolled += 1
        except Exception as e:
            rslogger.error(f"Error enrolling {row[0] if row else '?'}: {e}")
            results.append(
                {
                    "username": row[0] if row else "?",
                    "status": f"error: {e}",
                    "category": "error",
                }
            )
            failed += 1
    # Render a results page with a table
    if failed > 0:
        mess = f"Enrollment completed with {enrolled} successful enrollments and {failed} failures."
    else:
        mess = f"All {enrolled} students enrolled successfully."
    templates = get_shared_templates()
    return templates.TemplateResponse(
        request,
        "admin/instructor/enroll_results.html",
        {
            "request": request,
            "results": results,
            "course": course,
            "user": user,
            "mess": mess,
        },
    )


# Assignment Copy Models
def _retired_exercises_note(count: int) -> str:
    """A sentence for the copy message when retired exercises came across."""
    if not count:
        return ""
    if count == 1:
        subject = "1 copied exercise has"
    else:
        subject = f"{count} copied exercises have"
    return (
        f" {subject} been retired by the book's editors. Retired exercises "
        "still work, but you may want to replace them."
    )


class CopyAssignmentRequest(BaseModel):
    source_course_id: int
    # None copies everything importable from the source course, which is what
    # this page is mostly used for.
    assignment_id: Optional[int] = None


@router.post("/copy_assignment")
@instructor_role_required()
@with_course()
async def copy_assignment(
    request: Request,
    copy_data: CopyAssignmentRequest,
    user=Depends(auth_manager),
    course=None,
):
    """
    Copy one assignment, or a whole course's worth, into the caller's course.

    Delegates to the same ``import_assignment`` the assignment browser uses
    rather than copying rows here. That is what lets this page copy from any
    course that shares something instead of only the instructor's own, and it
    picks up name de-duplication, cross-book reading handling and the record of
    where each copy came from -- none of which the old local copy had.
    """
    try:
        if copy_data.assignment_id is not None:
            result = await import_assignment(
                source_assignment_id=copy_data.assignment_id,
                target_course=course,
                importing_user=user,
            )
            message = (
                f'Copied as "{result.name}". It is hidden until you make it visible.'
            )
            if result.duedate_warning:
                message += f" {result.duedate_warning}"
            message += _retired_exercises_note(result.retired_exercises)
            return JSONResponse(
                content={
                    "success": True,
                    "message": message,
                    "imported": [result.name],
                    "skipped_existing": [],
                    "skipped_readings": result.skipped_readings,
                    "failed": [],
                    "duedate_warning": result.duedate_warning,
                    "retired_exercises": result.retired_exercises,
                }
            )

        bulk = await import_course_assignments(
            source_course_id=copy_data.source_course_id,
            target_course=course,
            importing_user=user,
        )

        if not bulk.imported and not bulk.skipped_existing and not bulk.failed:
            return JSONResponse(
                status_code=404,
                content={"success": False, "message": "No assignments to copy"},
            )

        parts = [f"Copied {len(bulk.imported)}"]
        if bulk.skipped_existing:
            parts.append(f"{len(bulk.skipped_existing)} already in your course")
        if bulk.failed:
            parts.append(f"{len(bulk.failed)} could not be copied")
        if bulk.skipped_readings:
            parts.append(f"{bulk.skipped_readings} readings left behind")
        if bulk.duedate_not_shifted:
            parts.append(f"{bulk.duedate_not_shifted} due dates not adjusted")

        message = ", ".join(parts) + ". Copies are hidden until you make them visible."
        if bulk.duedate_not_shifted:
            message += (
                " Some due dates could not be adjusted because a course timezone "
                "setting is invalid -- update it in Course Settings."
            )
        message += _retired_exercises_note(bulk.retired_exercises)

        return JSONResponse(
            content={
                "success": True,
                "message": message,
                "imported": bulk.imported,
                "skipped_existing": bulk.skipped_existing,
                "skipped_readings": bulk.skipped_readings,
                "failed": bulk.failed,
                "duedate_not_shifted": bulk.duedate_not_shifted,
                "retired_exercises": bulk.retired_exercises,
            }
        )

    except HTTPException as e:
        # import_assignment answers 404 for anything the caller may not see, so
        # a private foreign assignment does not confirm it exists.
        return JSONResponse(
            status_code=e.status_code,
            content={"success": False, "message": str(e.detail)},
        )
    except Exception as e:
        rslogger.error(f"Error copying assignment: {e}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "Internal server error"},
        )


# The due-date arithmetic now lives beside the assignment CRUD so this page and
# the cross-course import share one implementation. Kept under the original
# private name because this module and its tests already refer to it that way.
_term_start_utc = term_start_utc


def _shift_between_terms(
    when: Optional[datetime.datetime], source_course, target_course
) -> Optional[datetime.datetime]:
    """Re-date ``when`` to the target term, keeping its offset from term start.

    Both term starts are anchored in their own course timezone so the offset is
    preserved as local wall clock time, even when the two terms fall on
    opposite sides of a DST change. A missing term start on either course
    leaves the date alone -- there is nothing to measure the offset against.
    """
    if when is None:
        return None
    if not (source_course.term_start_date and target_course.term_start_date):
        return when
    delta = when - _term_start_utc(
        source_course.term_start_date, source_course.timezone
    )
    return (
        _term_start_utc(target_course.term_start_date, target_course.timezone) + delta
    )


async def _copy_one_assignment(
    source_course_name: str, old_assignment_id: int, target_course
) -> str:
    """
    Copy a single assignment from source course to target course.
    Adjusts the due date and the visibility dates based on the difference in
    course start dates.

    :param source_course_name: Name of the source course
    :param old_assignment_id: ID of the assignment to copy
    :param target_course: Target course object
    :return: "success" if successful, error message if failed
    """
    try:
        # Get course information
        source_course = await fetch_course(source_course_name)
        old_assignment = await fetch_one_assignment(old_assignment_id)

        # Every date on the assignment moves by the same term-start offset, so
        # a schedule set up in one term lands on the same relative days in the
        # next one.
        due_date = _shift_between_terms(
            old_assignment.duedate, source_course, target_course
        )
        visible_on = _shift_between_terms(
            old_assignment.visible_on, source_course, target_course
        )
        hidden_on = _shift_between_terms(
            old_assignment.hidden_on, source_course, target_course
        )

        # Fix potential backward incompatibility with assignment kinds
        if old_assignment.kind == "Regular":
            old_assignment.is_timed = False  # Regular assignments cannot be timed
            old_assignment.is_peer = False  # Regular assignments cannot be peer
        if old_assignment.kind == "Timed":
            old_assignment.is_peer = False
            old_assignment.is_timed = True  # Timed assignments must be timed
        if old_assignment.kind == "Peer":
            old_assignment.is_peer = True
            old_assignment.is_timed = False  # Peer assignments cannot be timed
        new_assignment_data = AssignmentValidator(
            course=target_course.id,
            name=old_assignment.name,
            duedate=due_date,
            updated_date=datetime.datetime.now(),
            description=old_assignment.description,
            points=old_assignment.points,
            threshold_pct=old_assignment.threshold_pct,
            is_timed=old_assignment.is_timed,
            is_peer=old_assignment.is_peer,
            time_limit=old_assignment.time_limit,
            from_source=old_assignment.from_source,
            nofeedback=old_assignment.nofeedback,
            nopause=old_assignment.nopause,
            released=old_assignment.released,
            visible=False,
            visible_on=visible_on,
            hidden_on=hidden_on,
            allow_self_autograde=old_assignment.allow_self_autograde,
            current_index=0,
            enforce_due=old_assignment.enforce_due,
            peer_async_visible=old_assignment.peer_async_visible,
            kind=old_assignment.kind,
        )

        new_assignment = await create_assignment(new_assignment_data)

        # Copy assignment questions
        assignment_questions = await fetch_assignment_questions(old_assignment_id)

        for question_data in assignment_questions:
            assignment_question = question_data.AssignmentQuestion

            new_assignment_question_data = AssignmentQuestionValidator(
                assignment_id=new_assignment.id,
                question_id=assignment_question.question_id,
                points=assignment_question.points,
                timed=assignment_question.timed,
                autograde=assignment_question.autograde,
                which_to_grade=assignment_question.which_to_grade,
                reading_assignment=assignment_question.reading_assignment,
                sorting_priority=assignment_question.sorting_priority,
                activities_required=assignment_question.activities_required,
            )

            await create_assignment_question(new_assignment_question_data)

        return "success"

    except Exception as e:
        rslogger.error(f"Error copying assignment {old_assignment_id}: {e}")
        return f"failed: {str(e)}"


class FlagQuestionRequest(BaseModel):
    question_name: str


@router.post("/flag_question")
@instructor_role_required()
@with_course()
async def flag_question(
    request: Request,
    body: FlagQuestionRequest,
    user=Depends(auth_manager),
    course=None,
):
    qname = body.question_name
    rslogger.debug(f"Flagging question: {qname} in course: {course.course_name}")
    question = await fetch_question(qname, basecourse=course.base_course)
    if not question:
        return JSONResponse(
            status_code=404,
            content={"success": False, "message": "Question not found"},
        )
    question.review_flag = True
    try:
        await update_question(question)

    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": f"An error occurred: {str(e)}"},
        )
    return JSONResponse(
        status_code=200,
        content={"success": True, "message": "Question flagged successfully"},
    )


@router.get("/sectest")
async def root(request: Request, response_class: JSONResponse):
    rslogger.debug("Received request for /sectest")
    rslogger.debug(
        f"scheme: {request.url.scheme}, is_secure: {request.url.scheme == 'https'}"
    )
    return make_json_response(
        detail={
            "scheme": request.url.scheme,
            "is_secure": request.url.scheme == "https",
            "headers": dict(request.headers),
        }
    )


# Designer page endpoints (moved to end of file)
@router.get("/create_course", response_class=HTMLResponse)
async def get_create_course_page(request: Request, user=Depends(auth_manager)):
    """
    Display the course designer form for instructors.
    """
    templates = get_shared_templates()
    # Fetch real course list from the library table
    course = user.course_name

    course_list = await fetch_library_books()
    # Convert LibraryValidator objects to dicts for template compatibility
    course_list = [c.dict() for c in course_list if c.for_classes]
    sections = sorted({c["shelf_section"] or "Misc" for c in course_list})
    context = {
        "request": request,
        "course_list": course_list,
        "sections": sections,
        "current_date": datetime.date.today().strftime("%Y-%m-%d"),
        "course": course,
        "user": user,
    }
    return templates.TemplateResponse(
        request, "admin/instructor/create_course.html", context
    )


def _parse_start_date(startdate: str) -> datetime.date:
    """Parse the course start date from the designer form.

    The form uses a native date input (ISO format), but accept the legacy
    mm/dd/yyyy format as well for stale/cached copies of the form.
    """
    if not startdate:
        return datetime.date.today()
    for fmt in ("%Y-%m-%d", "%m/%d/%Y"):
        try:
            return datetime.datetime.strptime(startdate, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Unrecognized start date: {startdate}")


@router.post("/create_course", response_class=HTMLResponse)
async def post_create_course_page(
    request: Request,
    institution: str = Form(...),
    state: str = Form(...),
    domainname: str = Form(...),
    courselevel: str = Form(...),
    coursetype: str = Form(...),
    projectname: str = Form(...),
    loginreq: str = Form(None),
    allowpairs: str = Form(None),
    instructor: str = Form(None),
    startdate: str = Form(...),
    invoice: str = Form(None),
    timezone: str = Form(...),
    user=Depends(auth_manager),
    course=None,
):
    """
    Process the course designer form submission.
    """
    templates = get_shared_templates()
    # Prepare course data for validator
    try:
        # Validate the free-text fields before they reach the database. Without
        # this, an over-long institution or course name failed with a raw column
        # overflow, and a course name containing spaces was accepted but produced
        # a course whose pages would not render.
        institution = clean_text(institution)
        projectname = clean_text(projectname)
        field_errors = [
            err
            for err in (
                validate_text_field(institution, "Institution"),
                validate_text_field(projectname, "Course name"),
            )
            if err
        ]
        if projectname and not COURSE_NAME_RE.match(projectname):
            field_errors.append(
                "Course name may only contain letters, digits, hyphens, and "
                "underscores (no spaces)."
            )
        if field_errors:
            raise ValueError(" ".join(field_errors))

        course_data = {
            "course_name": projectname,
            "term_start_date": _parse_start_date(startdate),
            "institution": institution,
            "base_course": coursetype,
            "python3": True,
            "login_required": loginreq == "true",
            "allow_pairs": allowpairs == "true",
            "courselevel": courselevel,
            "state": state,
            "domain_name": domainname,
            "timezone": timezone,
            "downloads_enabled": False,
            "new_server": True,
        }
        course_validator = CoursesValidator(**course_data)
        new_course = await create_course(course_validator)

        # if invoice is true then we need to create an invoice for the course
        if invoice == "true":
            await create_invoice_request(user.username, projectname, 0.0, user.email)
        # Copy attributes from base course
        bc = await fetch_course(coursetype)
        attrs = await fetch_all_course_attributes(bc.id)
        for key, value in attrs.items():
            await create_course_attribute(new_course.id, key, value)

        # Enroll user in course and make instructor
        await create_user_course_entry(user.id, new_course.id)
        igroup = await fetch_group("instructor")
        groups = await fetch_membership(igroup.id, user.id)
        if not groups:
            await create_membership(igroup.id, user.id)
        await create_course_instructor(new_course.id, user.id)
        await update_user(
            user.id, {"course_id": new_course.id, "course_name": projectname}
        )
        rslogger.info(f"Created new course: {new_course.id}")

        # Build the link the instructor can follow to open their new course.
        # settings.server_url resolves to LOAD_BALANCER_HOST/RUNESTONE_HOST in
        # production and falls back to localhost for local development.
        course_url = (
            f"{settings.server_url}/ns/books/published/{projectname}/index.html"
        )
        # The instructor Google group (if any) is stored on the base course's library entry.
        library_book = await fetch_library_book(coursetype)
        social_url = library_book.social_url if library_book else ""
        invoice_url = f"{settings.server_url}/assignment/instructor/invoice_request"
        # Send the welcome email. Failures are logged but must not block course creation.
        try:
            await send_welcome_email(
                to=user.email,
                course_name=projectname,
                course_url=course_url,
                social_url=social_url or "",
                invoice_url=invoice_url,
            )
        except Exception as e:
            rslogger.error(f"Failed to send welcome email to {user.email}: {e}")

        # Success: show welcome page
        context = {
            "course": new_course,
            "user": user,
            "request": request,
            "coursename": projectname,
            "social_url": social_url or None,
        }
        return templates.TemplateResponse(
            request, "admin/instructor/build.html", context
        )
    except Exception as e:
        # On error, show designer page with error message
        course_list = await fetch_library_books()
        # Convert LibraryValidator objects to dicts for template compatibility
        course_list = [c.dict() for c in course_list if c.for_classes]
        sections = sorted({c["shelf_section"] or "Misc" for c in course_list})

        context = {
            "request": request,
            "message": f"Error creating course: {e}",
            "course": course,
            "user": user,
            "course_list": course_list,
            "sections": sections,
            "submitted": {
                "institution": institution,
                "state": state,
                "domainname": domainname,
                "courselevel": courselevel,
                "coursetype": coursetype,
                "projectname": projectname,
                "loginreq": loginreq,
                "allowpairs": allowpairs,
                "instructor": instructor,
                "startdate": startdate,
                "invoice": invoice,
                "timezone": timezone,
            },
        }
        return templates.TemplateResponse(
            request, "admin/instructor/create_course.html", context
        )
