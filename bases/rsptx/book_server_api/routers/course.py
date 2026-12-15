# ********************************
# |docname| - Create a course page
# ********************************
#
# Imports
# =======
# These are listed in the order prescribed by `PEP 8`_.
#
# Standard library
# ----------------
import datetime

# Third-party imports
# -------------------
from fastapi import APIRouter, Request, Depends, status

# Local application imports
# -------------------------

from rsptx.auth.session import auth_manager
from rsptx.templates import get_jinja_templates, get_shared_templates
from rsptx.templates.ebook_config import ebook_config_override
from rsptx.db.crud import (
    fetch_assignments,
    fetch_all_assignment_stats,
    course_attr_is_true,
    course_has_peer_assignments,
    fetch_course,
    fetch_all_course_attributes,
    fetch_courses_for_user,
    fetch_course_instructors,
    fetch_deadline_exception,
    fetch_last_page,
    fetch_library_book,
    update_user,
    fetch_lti_version,
    is_course_grader,
)
from rsptx.configuration import settings
from rsptx.logging import rslogger
from rsptx.response_helpers import construct_course_url, safe_join
from rsptx.response_helpers.core import canonical_utcnow, make_json_response
from rsptx.auth.session import is_instructor
from rsptx.db.crud.assignment import is_assignment_visible_to_students
from rsptx.grading_helpers.core import adjust_deadlines

# .. _APIRouter config:
#
# Routing
# =======
# Setup the router object for the endpoints defined in this file.  These will
# be `connected <included routing>` to the main application in `../main.py`.
router = APIRouter(
    # shortcut so we don't have to repeat this part
    prefix="/course",
    tags=["course"],
)


@router.api_route("/index", methods=["GET", "POST"])
async def index(request: Request, user=Depends(auth_manager)):
    """Fetch current course information
       Fetch current assignment information

    :param request: _description_
    :type request: Request
    """
    course_name = user.course_name
    course = await fetch_course(course_name)
    instructors = await fetch_course_instructors(course_name)
    rslogger.debug(f"{instructors=}")
    attrs = await fetch_all_course_attributes(course.id)
    book = await fetch_library_book(course.base_course)

    course_markup_system = attrs.get("markup_system", "Runestone")

    row = await fetch_last_page(user, course_name)
    if row:
        last_page_url = row.last_page_url
    else:
        last_page_url = None

    is_lti1p1_course = await fetch_lti_version(course.id) == "1.1"
    course_list = await fetch_courses_for_user(user.id)
    course_list.sort(key=lambda x: x.id, reverse=True)
    user_is_instructor = await is_instructor(request, user)
    user_is_delegated_grader = not user_is_instructor and await is_course_grader(
        course.id, user.id
    )
    if user_is_instructor:
        # if the user is an instructor, we need to show all assignments
        assignments = await fetch_assignments(course.course_name, fetch_all=True)
    else:
        # Use is_visible=True to apply SQL-level scheduled visibility filtering
        # (respects visible_on and hidden_on dates)
        assignments = await fetch_assignments(course.course_name, is_visible=True)

    accommodations = await fetch_deadline_exception(
        course.id, user.username, fetch_all=True
    )
    # filter assignments based on deadline exceptions
    assignment_ids = [a.assignment_id for a in accommodations]
    if not user_is_instructor:
        # Also include assignments the student has deadline exceptions for,
        # even if they are not currently visible via scheduled dates
        if assignment_ids:
            all_assignments = await fetch_assignments(
                course.course_name, fetch_all=True
            )
            exception_assignments = [
                a
                for a in all_assignments
                if a.id in assignment_ids and not is_assignment_visible_to_students(a)
            ]
            assignments = list(assignments) + exception_assignments
    assignments = adjust_deadlines(assignments, accommodations)

    now = canonical_utcnow()

    def sort_key(assignment):
        # duedate is stored as naive UTC, so it is directly comparable to now.
        # Upcoming assignments sort first, closest deadline first.
        return (
            assignment.duedate < now,
            abs((assignment.duedate - now).total_seconds()),
        )

    assignments.sort(key=sort_key)

    stats_list = await fetch_all_assignment_stats(course_name, user.id)
    stats = {}
    for s in stats_list:
        stats[s.assignment] = s
    rslogger.debug(f"stats: {stats}")

    # Build a visibility map for the template.
    # For instructors: enables the "Student View: Hide Hidden Assignments" toggle
    # For students: ensures scheduled assignments (visible_on/hidden_on) get correct CSS class
    visibility_map = {}
    for a in assignments:
        visibility_map[a.id] = is_assignment_visible_to_students(a)

    use_pretext_student_pages = course_attr_is_true(
        attrs, "use_pretext_student_pages", default=True
    )
    if use_pretext_student_pages:
        book_path = safe_join(
            settings.book_path,
            course.base_course,
            "published",
            course.base_course,
        )
        if book_path:
            templates = get_jinja_templates(book_path)
        else:
            templates = get_shared_templates()
    else:
        templates = get_shared_templates()

    context = {
        "assignment_list": assignments,
        "stats": stats,
        "course": course,
        "is_old_course": course.term_start_date
        < (datetime.datetime.now() - datetime.timedelta(weeks=52)).date(),
        "user": user,
        "request": request,
        "institution": course.institution,
        "instructor_list": instructors,
        "base_course": course.base_course,
        "origin": course_markup_system,
        "book": book,
        "lastPageUrl": last_page_url,
        "student_page": True,
        "course_list": course_list,
        "is_instructor": "true" if user_is_instructor else "false",
        "is_delegated_grader": user_is_delegated_grader,
        "has_discussion_group": book.social_url if book else None,
        "lti1p1": is_lti1p1_course,
        "now": now,
        "visibility_map": visibility_map,
        "course_attrs": attrs,
        "course_name": course.course_name,
        "base_url": construct_course_url(course),
        "settings": settings,
    }
    # Both menus need this: a book without its own _base.html falls back to the
    # shared one, whose _navbar.html ignores ebook_config_override.
    has_peer_assignments = await course_has_peer_assignments(course.id)
    context["has_peer_assignments"] = has_peer_assignments
    if use_pretext_student_pages:
        context["ebook_config_override"] = await ebook_config_override(
            course=course,
            user=user,
            user_is_instructor=user_is_instructor,
            course_attrs=attrs,
            # null, not []: an empty array is truthy in JS, so bookfuncs
            # would draw a stale assignment's reading tracker here.
            readings=None,
            activities={},
            has_peer_assignments=has_peer_assignments,
        )
    return templates.TemplateResponse(
        request, "book/course/current_course.html", context
    )


@router.api_route("/changeCourse/{course_name:str}", methods=["GET", "POST"])
async def change_course(request: Request, course_name: str, user=Depends(auth_manager)):
    """Change the current course.

    The user may only switch to a course they are actually enrolled in;
    otherwise they could set their current course to an arbitrary course and
    read its roster/content.
    """
    course = await fetch_course(course_name)
    if not course:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND,
            detail={"status": "error", "message": "Course not found"},
        )

    # Verify enrollment: fetch_courses_for_user returns the matching course(s)
    # for this user, filtered by course_id when provided.
    enrolled = await fetch_courses_for_user(user.id, course_id=course.id)
    if not enrolled:
        return make_json_response(
            status=status.HTTP_403_FORBIDDEN,
            detail={
                "status": "error",
                "message": "You are not enrolled in that course",
            },
        )

    d = {"course_name": course_name, "course_id": course.id}
    await update_user(user.id, d)
    return make_json_response(detail={"status": "success"})
