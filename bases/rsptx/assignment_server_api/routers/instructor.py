import csv
import datetime
import json
import pathlib
import io


from fastapi import (
    APIRouter,
    Cookie,
    Depends,
    HTTPException,
    Request,
    status,
    Form,
)
from fastapi.responses import (
    HTMLResponse,
    RedirectResponse,
    JSONResponse,
    StreamingResponse,
)
from pydantic import BaseModel
from typing import List, Optional, Annotated, Iterable

# Local application imports
# -------------------------

from rsptx.db.crud import (
    count_retired_exercises,
    create_invoice_request,
    delete_lti_course,
    duplicate_assignment,
    fetch_assignment_ids_in_course,
    fetch_assignment_question_ids_outside_course,
    fetch_assignment_questions,
    fetch_assignments,
    fetch_problem_data,
    fetch_questions_by_search_criteria,
    fetch_question_count_per_subchapter,
    fetch_all_course_attributes,
    fetch_all_deadline_exceptions,
    create_assignment_question,
    create_deadline_exception,
    delete_deadline_exception,
    update_deadline_exception,
    upsert_deadline_exception,
    create_question,
    fetch_course,
    fetch_course_grader_users,
    fetch_instructor_courses,
    fetch_recent_instructor_courses,
    fetch_users_for_course,
    grant_course_grader,
    is_course_grader,
    create_code_entry,
    fetch_subchapters,
    create_assignment,
    fetch_questions_for_chapter_subchapter,
    remove_assignment_questions,
    reorder_assignment_questions,
    update_assignment_question,
    update_multiple_assignment_questions,
    update_assignment_exercises,
    update_assignment,
    update_question,
    fetch_question_by_id,
    fetch_retired_question_ids,
    fetch_one_assignment,
    fetch_late_students_for_assignment,
    fetch_student_assignment_scores,
    fetch_grade,
    fetch_user,
    record_course_access,
    update_user,
    user_in_course,
    revoke_course_grader,
    get_peer_votes,
    search_exercises,
    fetch_shareable_assignment_tree,
    search_assignments,
    search_shareable_courses,
    import_assignment,
    import_course_assignments,
    fetch_assignment_for_preview,
    create_api_token,
    delete_api_token,
    fetch_all_api_tokens,
    update_source_code,
    fetch_all_datafiles,
    check_datafile_exists,
    generate_datafile_acid,
    fetch_datafile_by_acid,
    update_datafile,
    delete_datafile,
)
from rsptx.db.crud.question import validate_question_name_unique, copy_question
from rsptx.db.crud.assignment import (
    add_assignment_question,
    delete_assignment,
    is_assignment_visible_to_students,
)
from rsptx.auth.session import auth_manager, is_instructor
from rsptx.grading_helpers.comments import display_comment
from rsptx.templates import format_course_datetime, get_shared_templates
from rsptx.configuration import settings
from rsptx.response_helpers import prepare_question_htmlsrc
from rsptx.response_helpers.core import (
    make_json_response,
    get_webpack_static_imports,
    get_react_imports,
    canonical_utcnow,
)
from rsptx.db.models import (
    AssignmentQuestionValidator,
    AssignmentValidator,
    CodeValidator,
    QuestionValidator,
)
from rsptx.endpoint_validators import with_course, instructor_role_required
from rsptx.validation.schemas import (
    AssignmentIncoming,
    AssignmentQuestionIncoming,
    QuestionIncoming,
    SearchSpecification,
    UpdateAssignmentExercisesPayload,
    AssignmentQuestionUpdateDict,
    ExercisesSearchRequest,
    AssignmentsSearchRequest,
    CreateExercisesPayload,
    ValidateQuestionNameRequest,
    CopyQuestionRequest,
)
from rsptx.logging import rslogger
from rsptx.analytics import log_this_function
from rsptx.data_types.which_to_grade import WhichToGradeOptions
from rsptx.data_types.autograde import AutogradeOptions, effective_autograde
from rsptx.data_types.language import LanguageOptions
from rsptx.data_types.question_type import QuestionType

# Routing
# =======
# See `APIRouter config` for an explanation of this approach.
router = APIRouter(
    prefix="/instructor",
    tags=["instructor"],
)


class DelegatedGraderPayload(BaseModel):
    user_id: int


class SwitchInstructorCourseRequest(BaseModel):
    course_name: str


@router.get("/courses/recent")
@instructor_role_required()
async def get_recent_instructor_courses(request: Request, user=Depends(auth_manager)):
    """Return the ten most recently accessed courses taught by the user."""
    courses = await fetch_recent_instructor_courses(user.id, limit=10)
    return make_json_response(
        status=status.HTTP_200_OK,
        detail={
            "courses": [
                {
                    **course,
                    "is_current": course["course_name"] == user.course_name,
                }
                for course in courses
            ]
        },
    )


@router.post("/courses/switch")
@instructor_role_required()
async def switch_instructor_course(
    request: Request,
    payload: SwitchInstructorCourseRequest,
    user=Depends(auth_manager),
):
    """Make one of the caller's instructor courses their active course."""
    course = await fetch_course(payload.course_name)
    if not course or not await fetch_instructor_courses(user.id, course.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not an instructor for that course",
        )

    await update_user(
        user.id, {"course_name": course.course_name, "course_id": course.id}
    )
    await record_course_access(user.username, course.course_name, canonical_utcnow())
    return make_json_response(
        status=status.HTTP_200_OK,
        detail={"status": "success", "course_name": course.course_name},
    )


@router.get("/reviewPeerAssignment")
async def review_peer_assignment(
    request: Request,
    assignment_id: Optional[int] = None,
    user=Depends(auth_manager),
):
    """
    This is the endpoint for reviewing a peer assignment. It is used by instructors to review peer assignments.
    """
    # Fetch the course
    course = await fetch_course(user.course_name)

    if assignment_id is None:
        rslogger.error("BAD ASSIGNMENT = %s assignment %s", course, assignment_id)
        return RedirectResponse("/assignment/peer/instructor")

    # Check if the user is an instructor
    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "not an instructor"},
        )

    # Fetch course attributes
    course_attrs = await fetch_all_course_attributes(course.id)
    course_origin = course_attrs.get("markup_system", "Runestone")

    # Fetch assignment details
    assignment = await fetch_one_assignment(assignment_id)

    if not assignment:
        rslogger.error(
            "NO ASSIGNMENT assign_id = %s course = %s user = %s",
            assignment_id,
            course,
            user.username,
        )
        return RedirectResponse("/assignment/peer/instructor")

    if not is_assignment_visible_to_students(assignment):
        if not user_is_instructor:
            rslogger.error(
                f"Attempt to access invisible assignment {assignment_id} by {user.username}"
            )
            return RedirectResponse("/assignment/peer/instructor")

    # Fetch questions within the assignment
    questions = await fetch_assignment_questions(assignment_id)
    questions_list = []

    for q in questions:
        htmlsrc = prepare_question_htmlsrc(q.Question.htmlsrc, course)

        # Call the internal API to get the aggregate peer votes
        vote_1_results = await get_peer_votes(q.Question.name, course.course_name, 1)
        vote_2_results = await get_peer_votes(q.Question.name, course.course_name, 2)
        total_votes = {
            "vote_1": aggregate_peer_votes(vote_1_results["acts"]),
            "vote_2": aggregate_peer_votes(vote_2_results["acts"]),
        }

        question_info = {
            "id": q.Question.id,
            "name": q.Question.name,
            "chapter": q.Question.chapter,
            "subchapter": q.Question.subchapter,
            "htmlsrc": htmlsrc,
            "question_type": q.Question.question_type,
            "points": q.AssignmentQuestion.points,
            "activities_required": q.AssignmentQuestion.activities_required,
            "reading_assignment": q.AssignmentQuestion.reading_assignment,
            "total_votes": total_votes,
        }
        questions_list.append(question_info)

    # Context dictionary to send in the JSON response
    context = {
        "message": f"Reviewing assignment {assignment_id}",
        "course": course,
        "user": user,
        "is_instructor": user_is_instructor,
        "request": request,
        "assignment_details": {
            "id": assignment.id,
            "name": assignment.name,
            "due_date": format_course_datetime(
                assignment.duedate, course.timezone, fmt="%Y-%m-%d %H:%M:%S"
            ),
            "visible": assignment.visible,
            "released": assignment.released,
            "description": assignment.description,
        },
        "origin": course_origin,
        "questions": questions_list,
        "ptx_js_version": course_attrs.get("ptx_js_version", "0.2"),
        "webwork_js_version": course_attrs.get("webwork_js_version", "2.20"),
        "latex_preamble": course_attrs.get("latex_macros", ""),
        "wp_imports": get_webpack_static_imports(course),
        "settings": settings,
    }

    templates = get_shared_templates()
    response = templates.TemplateResponse(
        request, "assignment/instructor/reviewPeerAssignment.html", context
    )

    return response


def aggregate_peer_votes(votes: List[str]):
    """
    Aggregate the peer votes for a voting stage given a list of useinfo acts.
    """
    # Dictionary to hold the counts
    counts = {}
    # Count the occurrences of each unique entry
    for vote in votes:
        components = vote.split(":")
        choice = components[1]

        if choice in counts:
            counts[choice] += 1
        else:
            counts[choice] = 1

    return {"counts": counts}


@router.get("/gradebook")
async def get_assignment_gb(
    request: Request, user=Depends(auth_manager), response_class=HTMLResponse
):
    """Serve the React gradebook at the established public URL."""
    return await get_builder(request, "/gradebook", user, response_class)


@router.get("/assignments")
@instructor_role_required()
@with_course()
async def get_assignments(
    request: Request,
    course=None,
):
    # todo: update fetch to only get new style??
    assignments = await fetch_assignments(course.course_name, fetch_all=True)
    rslogger.debug(f"Got assignments: {assignments} for {course.course_name}")

    return make_json_response(
        status=status.HTTP_200_OK, detail={"assignments": assignments}
    )


@router.get("/assignments/{assignment_id}")
@instructor_role_required()
@with_course()
async def get_assignment(request: Request, assignment_id: int, course=None):
    # todo: update fetch to only get new style??
    assignment = await fetch_one_assignment(assignment_id)
    # Only allow reading an assignment that belongs to the instructor's course.
    if not assignment or assignment.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )
    rslogger.debug(f"Got assignment: {assignment}")

    return make_json_response(
        status=status.HTTP_200_OK, detail={"assignment": assignment}
    )


@router.get("/assignments/{assignment_id}/late_students")
@instructor_role_required()
@with_course()
async def get_late_students(request: Request, assignment_id: int, course=None):
    """Return the students who have saved work for ``assignment_id`` after the
    (accommodation adjusted) deadline.

    Used by the gradebook to show, on demand, who turned in late work for a
    single assignment so the full gradebook does not have to compute this for
    every student up front.
    """
    assignment = await fetch_one_assignment(assignment_id)
    # Only expose data for an assignment that belongs to the instructor's course.
    if not assignment or assignment.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )

    students = await fetch_late_students_for_assignment(assignment_id)
    for s in students:
        first = (s.get("first_name") or "").strip()
        last = (s.get("last_name") or "").strip()
        s["name"] = (f"{first} {last}").strip() or s["username"]
        s["effective_due_date"] = s["effective_due_date"].isoformat()
        s["first_late_activity_at"] = s["first_late_activity_at"].isoformat()

    return make_json_response(
        status=status.HTTP_200_OK,
        detail={
            "assignment_id": assignment_id,
            "assignment_name": assignment.name,
            "enforce_due": bool(assignment.enforce_due),
            "due_date": assignment.duedate.isoformat(),
            "course_timezone": course.timezone or "UTC",
            "students": students,
        },
    )


@router.get("/assignments/{assignment_id}/student_scores")
@instructor_role_required()
@with_course()
async def get_student_assignment_scores(
    request: Request, assignment_id: int, username: str, course=None
):
    """Return one student's score on every question in ``assignment_id``.

    This backs the gradebook drill-down: clicking a single grade shows how that
    total was earned, question by question.  ``username`` is a query parameter
    rather than a path segment because usernames are frequently email addresses.
    """
    assignment = await fetch_one_assignment(assignment_id)
    # Only expose data for an assignment that belongs to the instructor's course.
    if not assignment or assignment.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )

    student = await fetch_user(username)
    # ...and only for a student the instructor actually teaches.
    if not student or not await user_in_course(student.id, course.id):
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Student not found in this course"
        )

    questions = await fetch_student_assignment_scores(
        assignment_id, username, course.course_name
    )
    # "autograded" and the hand-graded marker are bookkeeping, not feedback --
    # the drill-down should only show words an instructor actually wrote.
    for q in questions:
        q["comment"] = display_comment(q["comment"])
    grade = await fetch_grade(student.id, assignment_id)

    first = (student.first_name or "").strip()
    last = (student.last_name or "").strip()

    return make_json_response(
        status=status.HTTP_200_OK,
        detail={
            "assignment_id": assignment_id,
            "assignment_name": assignment.name,
            "assignment_points": assignment.points,
            "username": username,
            "student_name": (f"{first} {last}").strip() or username,
            "total_score": grade.score if grade else None,
            # A manually entered total is expected to differ from the sum of the
            # question scores; a computed one that differs is simply stale.
            "manual_total": bool(grade.manual_total) if grade else False,
            "questions": questions,
        },
    )


@router.post("/assignments")
@instructor_role_required()
@with_course()
async def new_assignment(
    request_data: AssignmentIncoming,
    request: Request,
    course=None,
):
    if request_data.kind == "Timed":
        request_data.is_timed = True
    elif request_data.kind == "Peer":
        request_data.is_peer = True

    new_assignment = AssignmentValidator(
        **request_data.model_dump(),
        course=course.id,
        released=True,
        from_source=False,
        current_index=0,
        updated_date=canonical_utcnow(),
        # Sharing is opt-in; the instructor turns it on later if they want to.
        is_private=True,
    )
    try:
        res = await create_assignment(new_assignment)
        rslogger.debug(f"Created assignment: {res} {res.id}")
    except Exception as e:
        rslogger.error(f"Error creating assignment: {new_assignment}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error creating assignment: {str(e)}",
        )

    return make_json_response(
        status=status.HTTP_201_CREATED, detail={"status": "success", "id": res.id}
    )


@router.put("/assignments/{assignment_id}")
@instructor_role_required()
@with_course()
async def do_update_assignment(
    request: Request,
    request_data: AssignmentValidator,
    course=None,
):
    # Verify the assignment being updated already belongs to the instructor's
    # course before mutating it. update_assignment keys by id, so without this
    # an instructor could overwrite (and re-stamp into their own course) an
    # assignment from another course by supplying its id.
    existing = await fetch_one_assignment(request_data.id)
    if not existing or existing.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )
    request_data.course = course.id
    rslogger.debug(f"Updating assignment: {request_data}")
    if request_data.current_index is None:
        request_data.current_index = 0
    try:
        await update_assignment(request_data)
    except Exception as e:
        rslogger.error(f"Error updating assignment: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error updating assignment: {str(e)}",
        )
    return make_json_response(status=status.HTTP_200_OK, detail={"status": "success"})


@router.get("/sections_for_chapter/{chapter}")
@instructor_role_required()
@with_course()
async def get_sections_for_chapter(
    request: Request,
    chapter: str,
    user=Depends(auth_manager),
    course=None,
    response_class=JSONResponse,
):
    """
    Get sections for a specific chapter.
    Specifically the section title and section label
    """
    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )

    sections = await fetch_subchapters(course.base_course, chapter)
    # make a list of dictionaries with section title and label
    sections = [
        {"title": section.sub_chapter_name, "label": section.sub_chapter_label}
        for section in sections
        if section.sub_chapter_name and section.sub_chapter_label
    ]
    return make_json_response(status=status.HTTP_200_OK, detail={"sections": sections})


@router.post("/new_question")
async def new_question(
    request_data: QuestionIncoming,
    request: Request,
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    # get the course
    course = await fetch_course(user.course_name)

    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )

    if request_data.author is None:
        request_data.author = user.first_name + " " + user.last_name

    if request_data.subchapter is None:
        request_data.subchapter = "Exercises"
    # First create the question
    new_question = QuestionValidator(
        **request_data.model_dump(),
        base_course=course.base_course,
        timestamp=canonical_utcnow(),
        is_private=False,
        practice=False,
        from_source=False,
        review_flag=False,
        owner=user.username,
    )
    try:
        q = await create_question(new_question)
    except Exception as e:
        rslogger.error(f"Error creating question: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error creating question: {str(e)}",
        )

    return make_json_response(
        status=status.HTTP_201_CREATED, detail={"status": "success", "id": q.id}
    )


@router.post("/update_question")
async def do_update_question(
    request: Request,
    request_data: QuestionIncoming,
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )
    course = await fetch_course(user.course_name)
    # Verify the question being updated belongs to the instructor's base course.
    # update_question keys by id and this endpoint stamps base_course with the
    # caller's course, so without this check an instructor could overwrite (and
    # re-home) a question belonging to another book by supplying its id.
    existing = await fetch_question_by_id(request_data.id)
    if not existing or existing.base_course != course.base_course:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Question not found"
        )
    # Every course using the book shares its questions, so only the question's
    # owner may change one. Anyone else can copy it and edit the copy.
    if existing.owner is None or existing.owner != user.username:
        return make_json_response(
            status=status.HTTP_403_FORBIDDEN,
            detail="You are not the owner of this question and cannot edit it",
        )
    rslogger.debug(f"Updating question: {request_data}")
    if request_data.author is None:
        request_data.author = user.first_name + " " + user.last_name
    if request_data.subchapter is None:
        request_data.subchapter = "Exercises"
    req = request_data.model_dump()
    req["question"] = req["source"]
    del req["source"]
    upd_question = QuestionValidator(
        **req,
        base_course=course.base_course,
        timestamp=canonical_utcnow(),
        is_private=request_data.is_private
        or False,  # Use value from request instead of hardcoding
        practice=False,
        from_source=False,
        review_flag=False,
    )

    try:
        await update_question(upd_question)
    except Exception as e:
        rslogger.error(f"Error updating question: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error updating question: {str(e)}",
        )
    return make_json_response(
        status=status.HTTP_200_OK, detail={"status": "success", "id": upd_question.id}
    )


async def _outside_course_refusal(
    course,
    assignment_ids: Iterable[Optional[int]] = (),
    assignment_question_ids: Iterable[Optional[int]] = (),
):
    """Refuse a request that would change another course's assignments.

    Return a 404 response to refuse, or ``None`` to let the request through.
    The CRUD functions key off ids from the request, and the role check only
    says the caller instructs *their own* course, so any route that changes an
    assignment has to check both the assignments and the assignment_questions
    rows it was given. One bad id refuses the whole request.

    Rows that no longer exist are let through; see
    ``fetch_assignment_question_ids_outside_course``.
    """
    wanted = {i for i in assignment_ids if i is not None}
    row_ids = {i for i in assignment_question_ids if i is not None}
    if wanted == await fetch_assignment_ids_in_course(
        wanted, course.id
    ) and not await fetch_assignment_question_ids_outside_course(row_ids, course.id):
        return None

    rslogger.error(
        f"Refused a change outside {course.course_name}: "
        f"assignments {wanted}, assignment questions {row_ids}"
    )
    return make_json_response(
        status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
    )


async def _retired_question_refusal(question_ids: List[int]):
    """Decide whether ``question_ids`` may be newly attached to an assignment.

    Return an error response to refuse, or ``None`` to let them through. One
    retired exercise refuses the whole request, so the page and the assignment
    cannot end up disagreeing about what was added.

    Exercise search already hides retired exercises, so the assignment builder
    never offers one. This is for the request that does not come from a fresh
    search: a tab left open since before the exercise was retired, or a client
    posting an id it already knew. The message is shown to the instructor as
    is, which is why it says what to do next.

    Importing or duplicating an assignment is a different road and stays open
    on purpose: those bring retired exercises along and tell the instructor
    how many (see ``count_retired_exercises``). So does copying an exercise,
    which is how an instructor makes a repaired version of a retired one.
    """
    retired = await fetch_retired_question_ids(question_ids)
    if not retired:
        return None

    if len(question_ids) == 1:
        problem = (
            "This exercise has been retired by the book's editors, "
            "so it can't be added to an assignment."
        )
    else:
        count = len(retired)
        problem = (
            f"{count} of these exercises {'has' if count == 1 else 'have'} been "
            "retired by the book's editors and can't be added to an assignment, "
            "so nothing was added."
        )
    return make_json_response(
        status=status.HTTP_409_CONFLICT,
        detail=f"{problem} Refresh the page to see the current exercises.",
    )


@router.post("/new_assignment_q")
@instructor_role_required()
@with_course()
async def new_assignment_question(
    request_data: AssignmentQuestionIncoming,
    request: Request,
    course=None,
    response_class=JSONResponse,
):
    # Verify the target assignment belongs to the instructor's own course before
    # attaching a question to it. Without this an instructor (or any logged-in
    # user, prior to the decorators above) could modify assignments in other
    # courses by supplying an arbitrary assignment_id.
    assignment = await fetch_one_assignment(request_data.assignment_id)
    if not assignment or assignment.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )

    refusal = await _retired_question_refusal([request_data.question_id])
    if refusal:
        return refusal

    new_aq = AssignmentQuestionValidator(
        **request_data.model_dump(),
        timed=False,
        autograde="pct_correct",
        which_to_grade="best_answer",
        sorting_priority=0,
    )

    try:
        res = await create_assignment_question(new_aq)
        rslogger.debug(f"Created assignment question: {res} {res.id}")
    except Exception as e:
        rslogger.error(f"Error creating assignment question: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error creating assignment question: {str(e)}",
        )

    return make_json_response(
        status=status.HTTP_201_CREATED, detail={"status": "success", "id": res.id}
    )


class AQRequest(BaseModel):
    assignment: int


@router.post("/assignment_questions")
async def get_assignment_questions(
    request: Request,
    request_data: AQRequest,
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    # get the course
    course = await fetch_course(user.course_name)

    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )

    # Only allow reading questions for an assignment in the instructor's course.
    assignment = await fetch_one_assignment(request_data.assignment)
    if not assignment or assignment.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )

    res = await fetch_assignment_questions(request_data.assignment)
    countd = await fetch_question_count_per_subchapter(course.base_course)

    # res has two components: AssignmentQuestion and Question
    # res.AssignmentQuestion all the assignment question data
    # res.Question all the question data

    rslogger.debug(f"Got assignment questions: {res} for {request_data.assignment}")

    qlist = []
    for row in res:
        aq = AssignmentQuestionValidator.from_orm(row.AssignmentQuestion).model_dump()
        q = QuestionValidator.from_orm(row.Question).model_dump()
        if q["qnumber"] is not None:
            aq["qnumber"] = q["qnumber"]
        else:
            aq["qnumber"] = q["name"]

        if aq["reading_assignment"] == True:  # noqa: E712
            try:
                aq["numQuestions"] = max(countd[q["chapter"]][q["subchapter"]], 1)
            except KeyError:
                aq["numQuestions"] = 1

        # augment the assignment question with additional question data
        aq["name"] = q["name"]
        aq["subchapter"] = q["subchapter"]
        # fetch_assignment_questions outer joins the toc tables, so Chapter and
        # SubChapter are None when the question's labels no longer resolve (a
        # restructured book, an exercise copied from another book). Send None
        # and let the builder fall back to the raw chapter/subchapter labels.
        chapter, subchapter = row.Chapter, row.SubChapter
        aq["chapter_num"] = chapter.chapter_num if chapter else None
        aq["sub_chapter_num"] = subchapter.sub_chapter_num if subchapter else None
        aq["chapter_name"] = chapter.chapter_name if chapter else None
        aq["sub_chapter_name"] = subchapter.sub_chapter_name if subchapter else None
        aq["chapter"] = q["chapter"]
        aq["base_course"] = q["base_course"]
        aq["htmlsrc"] = q["htmlsrc"]
        aq["question_type"] = q["question_type"]
        if not aq["reading_assignment"]:
            # Report the policy the question is actually graded with: an old
            # Khan exercise may still store pct_correct, which is not among the
            # options the builder offers for it and would render as a blank cell.
            aq["autograde"] = effective_autograde(q["question_type"], aq["autograde"])
        aq["question_json"] = q["question_json"]
        aq["owner"] = q["owner"]
        aq["tags"] = q["tags"]
        aq["topic"] = q["topic"]
        aq["author"] = q["author"]
        aq["difficulty"] = q["difficulty"]
        aq["is_private"] = q["is_private"]
        # Set when the book's editors have retired the exercise. It keeps
        # working in this assignment; the builder marks the row so the
        # instructor knows it is no longer offered for new ones.
        aq["retired_on"] = q["retired_on"]
        qlist.append(aq)

    rslogger.debug(f"qlist: {qlist}")

    return make_json_response(status=status.HTTP_200_OK, detail={"exercises": qlist})


@router.put("/assignment_question/batch")
@instructor_role_required()
@with_course()
async def assignment_questions_batch(
    request: Request,
    request_data: list[AssignmentQuestionUpdateDict],
    user=Depends(auth_manager),
    response_class=JSONResponse,
    course=None,
):
    """
    Update multiple assignment questions and their associated questions in batch.
    The request_data is validated to ensure it contains required fields from both
    AssignmentQuestionValidator and QuestionValidator.
    """
    # Check assignment_id too: it is written to the row, so it could otherwise
    # move one of the caller's own rows into another course's assignment.
    refusal = await _outside_course_refusal(
        course,
        assignment_ids=[aq.get("assignment_id") for aq in request_data],
        assignment_question_ids=[aq.get("id") for aq in request_data],
    )
    if refusal:
        return refusal

    try:
        await update_multiple_assignment_questions(request_data, user.username)
    except Exception as e:
        rslogger.error(f"Error updating assignment questions: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error updating assignment questions: {str(e)}",
        )
    return make_json_response(status=status.HTTP_200_OK, detail={"status": "success"})


@router.put("/assignment_question")
@instructor_role_required()
@with_course()
async def up_assignment_question(
    request: Request,
    request_data: AssignmentQuestionValidator,
    user=Depends(auth_manager),
    response_class=JSONResponse,
    course=None,
):
    refusal = await _outside_course_refusal(
        course,
        assignment_ids=[request_data.assignment_id],
        assignment_question_ids=[request_data.id],
    )
    if refusal:
        return refusal

    try:
        await update_assignment_question(
            AssignmentQuestionValidator(**request_data.model_dump())
        )
    except Exception as e:
        rslogger.error(f"Error updating assignment question: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error updating assignment question: {str(e)}",
        )
    return make_json_response(status=status.HTTP_200_OK, detail={"status": "success"})


@router.put("/assignment_exercises")
@instructor_role_required()
@with_course()
async def put_assignment_exercises(
    request: Request,
    request_data: UpdateAssignmentExercisesPayload,
    course=None,
):
    rslogger.debug(f"Received payload: {request_data.dict()}")
    refusal = await _outside_course_refusal(
        course, assignment_ids=[request_data.assignmentId]
    )
    if refusal:
        return refusal

    refusal = await _retired_question_refusal(request_data.idsToAdd or [])
    if refusal:
        return refusal

    try:
        exercises = await update_assignment_exercises(request_data)
        return make_json_response(
            status=status.HTTP_200_OK,
            detail={"status": "success", "exercises": exercises},
        )
    except Exception as e:
        rslogger.error(f"Error updating assignment exercises: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error updating assignment exercises: {str(e)}",
        )


@router.post("/remove_assignment_questions")
async def remove_assignment_questions_ep(
    request: Request,
    request_data: List[int],
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )
    course = await fetch_course(user.course_name)
    refusal = await _outside_course_refusal(
        course, assignment_question_ids=request_data
    )
    if refusal:
        return refusal

    rslogger.debug(f"Removing assignment questions: {request_data}")
    try:
        await remove_assignment_questions(request_data)
    except Exception as e:
        rslogger.error(f"Error removing assignment questions: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error removing assignment questions: {str(e)}",
        )
    return make_json_response(status=status.HTTP_200_OK, detail={"status": "success"})


@router.post("/reorder_assignment_questions")
async def reorder_assignment_questions_ep(
    request: Request,
    request_data: List[int],
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )

    course = await fetch_course(user.course_name)
    refusal = await _outside_course_refusal(
        course, assignment_question_ids=request_data
    )
    if refusal:
        return refusal

    try:
        await reorder_assignment_questions(request_data)
    except Exception as e:
        rslogger.error(f"Error reordering assignment questions: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error reordering assignment questions: {str(e)}",
        )
    return make_json_response(status=status.HTTP_200_OK, detail={"status": "success"})


class PickerOptions(BaseModel):
    skipreading: Optional[bool] = False
    from_source_only: Optional[bool] = True
    pages_only: Optional[bool] = False


@router.post("/fetch_chooser_data")
async def fetch_chooser_data(
    request: Request,
    request_data: PickerOptions,
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    # get the course
    course = await fetch_course(user.course_name)

    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )
    res = await fetch_questions_for_chapter_subchapter(
        course.base_course,
        skipreading=request_data.skipreading,
        from_source_only=request_data.from_source_only,
        pages_only=request_data.pages_only,
        owner=user.username,
    )
    # The tree is plain JSON-ready dicts: jsonable_encoder walking every question
    # in the book was over a second of the event loop per call in production.
    return JSONResponse(content={"detail": {"questions": res}})


@router.post("/exercises/search")
@instructor_role_required()
@with_course()
async def search_exercises_endpoint(
    request: Request,
    search_request: ExercisesSearchRequest,
    user=Depends(auth_manager),
    response_class=JSONResponse,
    course=None,
):
    """
    Smart search for exercises with pagination, filtering, and sorting.

    - Uses consolidated filters object for all filter types including text search
    - Supports base_course flag to automatically use the current course's base course
    - Flexible sorting options
    - Advanced pagination
    """
    # Set base course if flag is enabled
    if search_request.use_base_course:
        search_request.base_course = course.base_course

    # Perform exercise search
    result = await search_exercises(search_request, owner=user.username)

    # Convert timestamps to strings for JSON
    exercises = []
    for exercise in result["exercises"]:
        exercise_dict = exercise.model_dump()
        if hasattr(exercise, "timestamp") and exercise.timestamp:
            exercise_dict["timestamp"] = exercise.timestamp.strftime(
                "%Y-%m-%d %H:%M:%S"
            )
        exercises.append(exercise_dict)

    return make_json_response(
        status=status.HTTP_200_OK,
        detail={"exercises": exercises, "pagination": result["pagination"]},
    )


@router.post("/search_questions")
async def search_questions(
    request: Request,
    request_data: SearchSpecification,
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    # get the course
    course = await fetch_course(user.course_name)

    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )

    if request_data.base_course == "true":
        request_data.base_course = course.base_course
    else:
        request_data.base_course = None

    res = await fetch_questions_by_search_criteria(request_data)

    qlist = []
    for row in res:
        row.timestamp = row.timestamp.strftime("%Y-%m-%d %H:%M:%S")
        qlist.append(row.model_dump())
    rslogger.debug(f"qlist: {qlist}")
    return make_json_response(status=status.HTTP_200_OK, detail={"questions": qlist})


async def get_builder(
    request: Request,
    path: str = "",
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    allow_delegated_grader: bool = False,
):
    # get the course
    course = await fetch_course(user.course_name)
    await log_this_function(user)
    user_is_instructor = await is_instructor(request, user=user)
    user_is_delegated_grader = allow_delegated_grader and await is_course_grader(
        course.id, user.id
    )
    if not (user_is_instructor or user_is_delegated_grader):
        return RedirectResponse(url="/")

    # verify that the instructor is allowed to access this assignment
    assignment_id = int(path) if path.isdigit() else None
    if assignment_id:
        assignment = await fetch_one_assignment(assignment_id)
        if assignment and (assignment.course != course.id):
            rslogger.error(
                f"Illegal Attempt to access assignment {assignment_id} by {user.username}"
            )
            return RedirectResponse(url="/")

    reactdir = pathlib.Path(__file__).parent.parent / "react"
    templates = get_shared_templates()
    wp_imports = get_webpack_static_imports(course)
    react_imports = get_react_imports(reactdir)
    course_attrs = await fetch_all_course_attributes(course.id)

    return templates.TemplateResponse(
        request,
        "assignment/instructor/builder.html",
        {
            "course": course,
            "request": request,
            "is_instructor": user_is_instructor,
            "student_page": False,
            "wp_imports": wp_imports,
            "react_imports": react_imports,
            "settings": settings,
            "latex_preamble": course_attrs.get("latex_macros", ""),
            "ptx_js_version": course_attrs.get("ptx_js_version", "0.2"),
            "webwork_js_version": course_attrs.get("webwork_js_version", "2.20"),
            "user": user,
        },
    )

    # with open(reactdir / "index.html") as f:
    #     content = f.read()
    # return HTMLResponse(content=content)


@router.get("/builder")
@router.get("/builder/{path:path}")
async def get_builder_page(
    request: Request,
    path: str = "",
    user=Depends(auth_manager),
    response_class=HTMLResponse,
):
    return await get_builder(request, path, user, response_class)


@router.get("/grader")
async def get_grader(
    request: Request, user=Depends(auth_manager), response_class=HTMLResponse
):
    return await get_builder(
        request,
        "/grader",
        user,
        response_class,
        allow_delegated_grader=True,
    )


@router.get("/grader/{subpath:path}")
async def get_grader_subpath(
    request: Request,
    subpath: str,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
):
    return await get_builder(
        request,
        "/grader",
        user,
        response_class,
        allow_delegated_grader=True,
    )


@router.get("/except")
async def get_except(
    request: Request, user=Depends(auth_manager), response_class=HTMLResponse
):
    return await get_builder(request, "/except", user, response_class)


@router.get("/admin")
async def get_admin(
    request: Request, user=Depends(auth_manager), response_class=HTMLResponse
):
    return await get_builder(request, "/admin", user, response_class)


@router.get("/cancel_lti")
async def cancel_lti(request: Request, user=Depends(auth_manager)):
    """
    Cancel the LTI 1.1 session.
    """
    # get the course
    course = await fetch_course(user.course_name)

    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return RedirectResponse(url="/")

    await delete_lti_course(course.id)

    return make_json_response(status=status.HTTP_200_OK, detail={"status": "success"})


@router.get("/invoice_request")
async def make_invoice_request(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
):
    """
    Process an invoice request.
    """
    # get the course
    course = await fetch_course(user.course_name)

    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )
    num_students = await fetch_users_for_course(course.course_name)

    amount = len(num_students) * 10.0
    referer = request.headers.get("Referer")
    context = dict(
        email=user.email,
        amount=amount,
        num_students=len(num_students),
        course=course,
        course_name=course.course_name,
        user=user,
        request=request,
        is_instructor=user_is_instructor,
        referer=referer,
    )
    templates = get_shared_templates()
    response = templates.TemplateResponse(
        request, "assignment/instructor/invoice.html", context
    )

    return response


@router.post("/invoice")
async def process_invoice_request(
    request: Request,
    email: Annotated[str, Form(...)],
    course_name: Annotated[str, Form(...)],
    referer: Annotated[str, Form(...)],
    amount: Annotated[float, Form(...)] = None,
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    rslogger.debug(f"Processing invoice request: {email} {amount} {course_name}")

    res = await create_invoice_request(user.username, course_name, amount, user.email)

    if not res:
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail="Error creating invoice request",
        )

    if referer == "None" or "invoice_request" in referer:
        referer = f"/ns/books/published/{course_name}/index.html"

    # the referer is the page that the user was on when they clicked the invoice request
    # the status code 302 is a redirect and will ensure that a GET is used
    # otherwise FastAPI will use the method of the original request which is a POST
    # in this case
    return RedirectResponse(url=referer, status_code=status.HTTP_302_FOUND)


@router.get("/course_roster")
@instructor_role_required()
async def get_course_roster(
    request: Request, user=Depends(auth_manager), response_class=JSONResponse
):
    """
    Get the list of students in the course.
    """

    students = await fetch_users_for_course(user.course_name)
    students = [
        s.model_dump(
            exclude={
                "created_on",
                "modified_on",
                "password",
                "reset_password_key",
                "registration_key",
            }
        )
        for s in students
    ]

    return make_json_response(status=status.HTTP_200_OK, detail={"students": students})


def _delegated_grader_user(user):
    return {
        "id": user.id,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "email": user.email,
    }


@router.get("/delegated_graders")
@instructor_role_required()
async def get_delegated_graders(request: Request, user=Depends(auth_manager)):
    """List delegated graders and course members who can be granted access."""

    course = await fetch_course(user.course_name)
    roster = await fetch_users_for_course(user.course_name)
    graders = await fetch_course_grader_users(course.id)
    grader_ids = {grader.id for grader in graders}
    return make_json_response(
        status=status.HTTP_200_OK,
        detail={
            "graders": [_delegated_grader_user(grader) for grader in graders],
            "eligible_students": [
                _delegated_grader_user(member)
                for member in roster
                if member.id not in grader_ids
            ],
        },
    )


@router.post("/delegated_graders")
@instructor_role_required()
async def add_delegated_grader(
    request: Request,
    payload: DelegatedGraderPayload,
    user=Depends(auth_manager),
):
    """Grant delegated grading only to a member of the active course."""

    course = await fetch_course(user.course_name)
    if not await user_in_course(payload.user_id, course.id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course member not found",
        )
    await grant_course_grader(course.id, payload.user_id)
    return make_json_response(
        status=status.HTTP_200_OK,
        detail={"user_id": payload.user_id},
    )


@router.delete("/delegated_graders/{user_id}")
@instructor_role_required()
async def remove_delegated_grader(
    request: Request,
    user_id: int,
    user=Depends(auth_manager),
):
    """Revoke delegated grading in the active course only."""

    course = await fetch_course(user.course_name)
    removed = await revoke_course_grader(course.id, user_id)
    return make_json_response(
        status=status.HTTP_200_OK,
        detail={"user_id": user_id, "removed": removed},
    )


@router.post("/save_exception")
async def save_exception(
    request: Request,
    request_data: dict,
    user=Depends(auth_manager),
    response_class=JSONResponse,
):
    """
    Save an exception to the database.
    """
    # get the course
    course = await fetch_course(user.course_name)

    user_is_instructor = await is_instructor(request, user=user)
    if not user_is_instructor:
        return make_json_response(
            status=status.HTTP_401_UNAUTHORIZED, detail="not an instructor"
        )

    refusal = await _outside_course_refusal(
        course, assignment_ids=[request_data["assignment_id"]]
    )
    if refusal:
        return refusal

    # Blank time_limit / due_date fields from the form mean "no change" --
    # store NULL, not an empty string, which the numeric columns reject.
    def blank_to_none(value):
        if isinstance(value, str) and value.strip() == "":
            return None
        return value

    time_limit = blank_to_none(request_data.get("time_limit"))
    due_date = blank_to_none(request_data.get("due_date"))

    # save the exception
    res = await create_deadline_exception(
        course.id,
        request_data["sid"],
        time_limit,
        due_date,
        request_data["visible"],
        request_data["assignment_id"],
        request_data["allowLink"],
    )

    if not res:
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail="Error saving exception",
        )
    else:
        return make_json_response(status=status.HTTP_200_OK, detail={"success": True})


@router.get("/which_to_grade_options")
@instructor_role_required()
async def get_which_to_grade_options(request: Request):
    options = [option.to_dict() for option in WhichToGradeOptions]
    return JSONResponse(content=options, status_code=status.HTTP_200_OK)


@router.get("/autograde_options")
@instructor_role_required()
async def get_autograde_options(request: Request):
    options = [option.to_dict() for option in AutogradeOptions]
    return JSONResponse(content=options, status_code=status.HTTP_200_OK)


@router.get("/language_options")
@instructor_role_required()
async def get_language_options(request: Request):
    options = [option.to_dict() for option in LanguageOptions]
    return JSONResponse(content=options, status_code=status.HTTP_200_OK)


@router.get("/question_type_options")
@instructor_role_required()
async def get_qt_options(request: Request):
    options = [option.to_dict() for option in QuestionType]
    return JSONResponse(content=options, status_code=status.HTTP_200_OK)


@router.get("/download_assignment/{assignment_id}")
@instructor_role_required()
async def do_download_assignment(
    assignment_id: int,
    request: Request,
    user=Depends(auth_manager),
    RS_info: Optional[str] = Cookie(None),
):
    """
    Download the specified assignment.
    """

    rslogger.debug(f"Downloading assignment: {assignment_id}")
    course_name = user.course_name

    course = await fetch_course(course_name)

    assigns = await fetch_assignments(course.course_name)
    current_assignment = None
    for assign in assigns:
        if assign.id == assignment_id:
            current_assignment = assign
            break
    if current_assignment is None:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND,
            detail=f"Assignment {assignment_id} not found",
        )

    res = await fetch_problem_data(assignment_id, course_name)
    aqs = await fetch_assignment_questions(assignment_id)
    if not aqs:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND,
            detail=f"Assignment questions for {assignment_id} not found",
        )

    # ``tz_offset`` is UTC minus local time in hours (Date.getTimezoneOffset() / 60),
    # and useinfo timestamps are stored as naive UTC, so local time is the stored
    # timestamp *minus* the offset -- as in analytics.py and rsptx.practice.core.
    tz_offset_hours = 0.0
    if RS_info:
        rslogger.debug(f"RS_info Cookie {RS_info}")
        # Note that to get to the value of the cookie you must use ``.value``
        try:
            tz_offset_hours = float(json.loads(RS_info).get("tz_offset", 0))
        except Exception:
            rslogger.warning("Could not parse RS_info cookie for tz_offset")

    dd = datetime.timedelta(hours=tz_offset_hours)

    csv_buffer = io.StringIO()
    csv_writer = csv.writer(csv_buffer)
    csv_writer.writerow(["Timestamp", "SID", "Div ID", "Event", "Act"])
    for row in res:
        csv_row = [row.ts - dd, row.sid, row.name, row.event, row.act]
        csv_writer.writerow(csv_row)
    csv_buffer.seek(0)

    # send the csv file to the user
    response = StreamingResponse(
        csv_buffer,
        media_type="text/csv",
    )
    response.headers["Content-Disposition"] = (
        f"attachment; filename=assignment_{assignment_id}.csv"
    )

    return response


@router.post("/question")
@instructor_role_required()
async def question_creation(
    request_data: CreateExercisesPayload, request: Request, user=Depends(auth_manager)
):
    if not request_data.author:
        request_data.author = user.first_name + " " + user.last_name

    course = await fetch_course(user.course_name)
    # Before creating anything, or a refusal would leave a stray question.
    refusal = await _outside_course_refusal(
        course, assignment_ids=[request_data.assignment_id]
    )
    if refusal:
        return refusal

    # Exclude assignment_id and is_reading parameters
    question_data = {
        key: value
        for key, value in request_data.model_dump().items()
        if key not in ("assignment_id", "is_reading")
    }

    if question_data["autograde"] and question_data["autograde"] != "unittest":
        rslogger.error(f"Bad value for autograde: {question_data['autograde']}")

    question_json = question_data["question_json"]
    if "suffix_code" in question_json and question_json["suffix_code"]:
        for utKeyword in ["assert", "unittest", "TEST_CASE", "junit"]:
            if utKeyword in question_json["suffix_code"]:
                question_data["autograde"] = "unittest"
                break

    try:
        question = await create_question(
            QuestionValidator(
                **question_data,
                base_course=course.base_course,
                timestamp=canonical_utcnow(),
                practice=False,
                from_source=False,
                review_flag=False,
                owner=user.username,
            )
        )

        await add_assignment_question(data=request_data, question=question)

    except Exception as e:
        rslogger.error(f"Error creating question: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST, detail=f"Error creating question: {e}"
        )

    return make_json_response(status=status.HTTP_201_CREATED)


class AddTokenRequest(BaseModel):
    provider: str
    tokens: List[str]


@router.post("/add_token")
@instructor_role_required()
@with_course()
async def add_api_token(
    request: Request,
    request_data: AddTokenRequest,
    course=None,
):
    """
    Add one or more API tokens for a given provider to the instructor's course.

    :param request_data: Contains provider name and list of tokens
    :param course: Course object from decorator
    :return: JSON response with success status
    """
    try:
        created_tokens = []
        for token in request_data.tokens:
            if token.strip():  # Only process non-empty tokens
                api_token = await create_api_token(
                    course_id=course.id,
                    provider=request_data.provider,
                    token=token.strip(),
                )
                created_tokens.append(api_token.id)

        return make_json_response(
            status=status.HTTP_201_CREATED,
            detail={
                "status": "success",
                "message": f"You have {len(created_tokens)} tokens for provider {request_data.provider}",
                "token_ids": created_tokens,
            },
        )
    except Exception as e:
        rslogger.error(f"Error adding API tokens: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error adding API tokens: {str(e)}",
        )


@router.get("/has_api_key")
@instructor_role_required()
@with_course()
async def has_api_key(request: Request, user=Depends(auth_manager), course=None):
    """Return whether the course has an API token and which async peer instruction settings are on."""
    tokens = await fetch_all_api_tokens(course.id)
    course_attrs = await fetch_all_course_attributes(course.id)
    async_llm_modes_enabled = (
        course_attrs.get("enable_async_llm_modes", "false") == "true"
    )
    async_conditions_enabled = (
        course_attrs.get("enable_async_conditions", "false") == "true"
    )
    return make_json_response(
        status=status.HTTP_200_OK,
        detail={
            "has_api_key": len(tokens) > 0,
            "async_llm_modes_enabled": async_llm_modes_enabled,
            "async_conditions_enabled": async_conditions_enabled,
        },
    )


@router.get("/add_token")
@instructor_role_required()
@with_course()
async def get_add_token_page(
    request: Request,
    user=Depends(auth_manager),
    response_class=HTMLResponse,
    course=None,
):
    """
    Display the token management page for instructors.
    """
    # Fetch all tokens for the course
    tokens = await fetch_all_api_tokens(course.id)

    # Build the itemized token list for the template
    token_list = []
    for token in tokens:
        token_list.append(
            {
                "id": token.id,
                "provider": token.provider,
                "masked_token": (
                    token.token[:4] + "****" + token.token[-4:]
                    if len(token.token) > 8
                    else "****"
                ),
            }
        )

    total_tokens = len(tokens)

    templates = get_shared_templates()
    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "student_page": False,
        "total_tokens": total_tokens,
        "token_list": token_list,
    }

    return templates.TemplateResponse(
        request, "assignment/instructor/add_token.html", context
    )


@router.delete("/delete_tokens")
@instructor_role_required()
@with_course()
async def delete_course_tokens(
    request: Request,
    course=None,
):
    """
    Delete all API tokens for the instructor's course.

    :param course: Course object from decorator
    :return: JSON response with success status and count of deleted tokens
    """
    try:
        deleted_count = await delete_api_token(course_id=course.id)

        return make_json_response(
            status=status.HTTP_200_OK,
            detail={
                "status": "success",
                "message": f"Successfully deleted {deleted_count} token(s)",
                "deleted_count": deleted_count,
            },
        )
    except Exception as e:
        rslogger.error(f"Error deleting API tokens for course {course.id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error deleting tokens: {str(e)}",
        )


@router.delete("/delete_token/{token_id}")
@instructor_role_required()
@with_course()
async def delete_single_token(
    token_id: int,
    request: Request,
    course=None,
):
    """
    Delete a specific API token for the instructor's course.

    :param token_id: ID of the token to delete
    :param course: Course object from decorator
    :return: JSON response with success status
    """
    try:
        deleted = await delete_api_token(course_id=course.id, token_id=token_id)
        if deleted:
            return make_json_response(
                status=status.HTTP_200_OK,
                detail={
                    "status": "success",
                    "message": "Token deleted successfully",
                },
            )
        else:
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail="Token not found",
            )
    except Exception as e:
        rslogger.error(
            f"Error deleting API token {token_id} for course {course.id}: {e}"
        )
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error deleting token: {str(e)}",
        )


@router.delete("/assignments/{assignment_id}")
@instructor_role_required()
@with_course()
async def remove_assignment(assignment_id: int, request: Request, course=None):
    # delete_assignment keys off the id alone, so without this check any
    # instructor could delete any assignment on the platform by guessing an id.
    existing = await fetch_one_assignment(assignment_id)
    if not existing or existing.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )

    rslogger.debug(f"Attempting to delete assignment {assignment_id}")
    try:
        await delete_assignment(assignment_id=assignment_id)
        rslogger.debug(f"Successfully deleted assignment {assignment_id}")
    except Exception as e:
        rslogger.error(f"Error deleting assignment {assignment_id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST, detail=f"Error deleting assignment: {e}"
        )
    return make_json_response(
        status=status.HTTP_200_OK,
        detail={
            "status": "success",
            "message": f"Assignment {assignment_id} deleted successfully",
        },
    )


@router.post("/validate_question_name")
@instructor_role_required()
@with_course()
async def validate_question_name(
    request: Request, request_data: ValidateQuestionNameRequest, course=None
):
    """
    Validate if a question name is unique within the course's base course.
    """
    try:
        # Use base_course from course context instead of request data
        is_unique = await validate_question_name_unique(
            name=request_data.name, base_course=course.base_course
        )

        return make_json_response(
            status=status.HTTP_200_OK, detail={"is_unique": is_unique}
        )
    except Exception as e:
        rslogger.error(f"Error validating question name: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error validating question name: {str(e)}",
        )


@router.post("/copy_question")
@instructor_role_required()
@with_course()
async def copy_question_endpoint(
    request: Request,
    request_data: CopyQuestionRequest,
    user=Depends(auth_manager),
    course=None,
):
    """
    Copy a question with a new name and owner.
    The user making the copy becomes the owner and author.
    The base_course is updated to the current user's course base_course.
    Optionally copy it to an assignment as well.
    """
    try:
        assignment_id = None
        if request_data.copy_to_assignment and request_data.assignment_id:
            assignment_id = request_data.assignment_id
            refusal = await _outside_course_refusal(
                course, assignment_ids=[assignment_id]
            )
            if refusal:
                return refusal

        new_question = await copy_question(
            original_question_id=request_data.original_question_id,
            new_name=request_data.new_name,
            new_owner=user.username,
            assignment_id=assignment_id,
            htmlsrc=request_data.htmlsrc,
            new_base_course=course.base_course,
        )

        return make_json_response(
            status=status.HTTP_201_CREATED,
            detail={
                "status": "success",
                "question_id": new_question.id,
                "message": "Question copied successfully",
            },
        )
    except Exception as e:
        rslogger.error(f"Error copying question: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error copying question: {str(e)}",
        )


@router.get("/accommodations")
@instructor_role_required()
@with_course()
async def get_accommodations(request: Request, course=None):
    """
    Get accommodations for a specific course.
    """
    try:
        accommodations = await fetch_all_deadline_exceptions(course.id)
        return make_json_response(
            status=status.HTTP_200_OK, detail={"accommodations": accommodations}
        )
    except Exception as e:
        rslogger.error(f"Error fetching accommodations: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error fetching accommodations: {str(e)}",
        )


@router.delete("/accommodation/{accommodation_id}")
@instructor_role_required()
@with_course()
async def delete_accommodations(request: Request, accommodation_id: int, course=None):
    """
    Delete accommodations
    """
    rslogger.debug(f"Got a request to delete accommodation {accommodation_id}")
    try:
        if not await delete_deadline_exception(accommodation_id, course.id):
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail=f"Accommodation {accommodation_id} not found",
            )
        return make_json_response(
            status=status.HTTP_200_OK,
            detail={
                "status": "success",
                "message": f"Accommodation {accommodation_id} deleted successfully",
            },
        )
    except Exception as e:
        rslogger.error(f"Error deleting accommodation {accommodation_id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error deleting accommodation: {str(e)}",
        )


class AccommodationPayload(BaseModel):
    sids: List[str]
    assignment_id: Optional[int] = None
    duedate: Optional[int] = None
    time_limit: Optional[float] = None
    visible: Optional[bool] = None
    allowLink: Optional[bool] = None


class AccommodationUpdatePayload(BaseModel):
    duedate: Optional[int] = None
    time_limit: Optional[float] = None
    visible: Optional[bool] = None
    allowLink: Optional[bool] = None


@router.post("/accommodation")
@instructor_role_required()
@with_course()
async def create_or_update_accommodation(
    request: Request, payload: AccommodationPayload, course=None
):
    """
    Create or update a deadline exception (extra time / extension) for one or
    more students. A NULL assignment_id applies the exception to every
    assignment for the student.
    """
    refusal = await _outside_course_refusal(
        course, assignment_ids=[payload.assignment_id]
    )
    if refusal:
        return refusal

    try:
        results = []
        for sid in payload.sids:
            entry = await upsert_deadline_exception(
                course_id=course.id,
                username=sid,
                time_limit=payload.time_limit,
                deadline=payload.duedate,
                visible=payload.visible,
                assignment_id=payload.assignment_id,
                allowLink=payload.allowLink,
            )
            results.append(entry.dict() if entry else None)
        return make_json_response(
            status=status.HTTP_200_OK, detail={"accommodations": results}
        )
    except Exception as e:
        rslogger.error(f"Error creating accommodation: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error creating accommodation: {str(e)}",
        )


@router.put("/accommodation/{accommodation_id}")
@instructor_role_required()
@with_course()
async def update_accommodation(
    request: Request,
    accommodation_id: int,
    payload: AccommodationUpdatePayload,
    course=None,
):
    """
    Update an existing deadline exception by its id.
    """
    try:
        entry = await update_deadline_exception(
            entry_id=accommodation_id,
            course_id=course.id,
            time_limit=payload.time_limit,
            deadline=payload.duedate,
            visible=payload.visible,
            allowLink=payload.allowLink,
        )
        if entry is None:
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail=f"Accommodation {accommodation_id} not found",
            )
        return make_json_response(
            status=status.HTTP_200_OK, detail={"accommodation": entry.dict()}
        )
    except Exception as e:
        rslogger.error(f"Error updating accommodation {accommodation_id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error updating accommodation: {str(e)}",
        )


@router.post("/assignments/{assignment_id}/duplicate")
@instructor_role_required()
@with_course()
async def duplicate_assignment_endpoint(
    assignment_id: int,
    request: Request,
    course=None,
):
    """
    Duplicate an assignment with all its exercises and readings.

    Duplicating is a within-course operation. Copying in from somewhere else
    goes through the import endpoint, which enforces the sharing rules -- so
    this has to refuse a foreign id or it would be a way around them.
    """
    source = await fetch_one_assignment(assignment_id)
    if not source or source.course != course.id:
        return make_json_response(
            status=status.HTTP_404_NOT_FOUND, detail="Assignment not found"
        )

    try:
        assignments = await fetch_assignments(course.course_name, fetch_all=True)
        existing_names = {assignment.name for assignment in assignments}

        new_assignment, new_name = await duplicate_assignment(
            original_assignment_id=assignment_id,
            course_id=course.id,
            existing_assignment_names=existing_names,
        )

        return make_json_response(
            status=status.HTTP_201_CREATED,
            detail={
                "status": "success",
                "id": new_assignment.id,
                "name": new_name,
                # The copy links the same exercises, retired ones included.
                "retired_exercises": await count_retired_exercises(new_assignment.id),
            },
        )

    except Exception as e:
        rslogger.error(f"Error duplicating assignment {assignment_id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error duplicating assignment: {str(e)}",
        )


@router.post("/assignments/search")
@instructor_role_required()
@with_course()
async def search_assignments_endpoint(
    request: Request,
    search_request: AssignmentsSearchRequest,
    user=Depends(auth_manager),
    course=None,
):
    """
    Browse assignments other instructors have marked as shareable.

    Results span every course on the platform, so an instructor can pick up a
    problem set from a course they have no connection to. ``use_base_course``
    narrows this to the caller's own book and ``only_my_courses`` to courses
    they instruct; the two are independent and apply together. The caller's
    current course is left out -- importing an assignment into the course it
    already lives in is not a thing anyone wants.

    Rows carry ``already_imported`` for anything the caller has previously
    imported into this course, which is what keeps a second import from
    happening by accident.
    """
    if search_request.use_base_course:
        search_request.base_course = course.base_course
    else:
        search_request.base_course = None

    try:
        result = await search_assignments(
            search_request,
            user_id=user.id,
            exclude_course_id=course.id,
            target_course_id=course.id,
            prefer_base_course=course.base_course,
        )
    except Exception as e:
        rslogger.error(f"Error searching assignments: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error searching assignments: {str(e)}",
        )

    return make_json_response(status=status.HTTP_200_OK, detail=result)


@router.get("/assignments/{assignment_id}/preview")
@instructor_role_required()
@with_course()
async def preview_assignment_endpoint(
    request: Request,
    assignment_id: int,
    user=Depends(auth_manager),
    course=None,
):
    """
    Summarize an assignment from another course before importing it.

    Deliberately separate from ``GET /assignments/{assignment_id}``, which is
    scoped to the caller's own course. Widening that endpoint to cover this case
    would put the "is it mine" and "is it shared" rules in one place where a
    later edit could blur them; this one answers only the sharing question.
    """
    try:
        preview = await fetch_assignment_for_preview(
            assignment_id, user_id=user.id, target_course=course
        )
    except HTTPException as e:
        return make_json_response(status=e.status_code, detail=e.detail)
    except Exception as e:
        rslogger.error(f"Error previewing assignment {assignment_id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error previewing assignment: {str(e)}",
        )

    return make_json_response(status=status.HTTP_200_OK, detail=preview)


@router.post("/assignments/{assignment_id}/import")
@instructor_role_required()
@with_course()
async def import_assignment_endpoint(
    request: Request,
    assignment_id: int,
    user=Depends(auth_manager),
    course=None,
):
    """
    Copy a shareable assignment from another course into the caller's course.

    The exercises are linked, not copied -- the same thing adding an exercise
    from another course already does. Readings are left behind when the books
    differ, since they name a subchapter of a book the caller's students are
    not reading; ``skipped_readings`` says how many. ``retired_exercises`` says
    how many of the exercises that did come across the book's editors have
    retired, which the caller may want to replace.
    """
    try:
        result = await import_assignment(
            source_assignment_id=assignment_id,
            target_course=course,
            importing_user=user,
        )
    except HTTPException as e:
        return make_json_response(status=e.status_code, detail=e.detail)
    except Exception as e:
        rslogger.error(f"Error importing assignment {assignment_id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error importing assignment: {str(e)}",
        )

    return make_json_response(
        status=status.HTTP_201_CREATED,
        detail={
            "status": "success",
            "id": result.assignment.id,
            "name": result.name,
            "skipped_readings": result.skipped_readings,
            "duedate_warning": result.duedate_warning,
            "retired_exercises": result.retired_exercises,
        },
    )


# Not under /assignments/: `GET /assignments/{assignment_id}` is registered far
# earlier in this file, and Starlette matches in registration order, so a path
# like /assignments/shareable_tree binds "shareable_tree" to assignment_id and
# dies in int coercion. A sibling of /shareable_courses cannot collide.
@router.get("/shareable_tree")
@instructor_role_required()
@with_course()
async def shareable_assignment_tree_endpoint(
    request: Request,
    search: str = "",
    use_base_course: bool = False,
    only_my_courses: bool = False,
    page: int = 0,
    limit: int = 20,
    user=Depends(auth_manager),
    course=None,
):
    """
    Courses with the assignments each offers, for the import browser's tree.

    Both levels in one response: the page is bounded by courses, so expanding
    one is instant rather than another round trip. The caller's own book sorts
    first, and every assignment says whether it is already in their course.
    """
    try:
        result = await fetch_shareable_assignment_tree(
            user_id=user.id,
            target_course=course,
            search=search,
            use_base_course=use_base_course,
            only_my_courses=only_my_courses,
            page=page,
            limit=min(max(limit, 1), 100),
        )
    except Exception as e:
        rslogger.error(f"Error building the shareable assignment tree: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error loading shared assignments: {str(e)}",
        )

    return make_json_response(status=status.HTTP_200_OK, detail=result)


@router.get("/shareable_courses")
@instructor_role_required()
@with_course()
async def shareable_courses_endpoint(
    request: Request,
    search: str = "",
    use_base_course: bool = False,
    only_my_courses: bool = False,
    page: int = 0,
    limit: int = 20,
    user=Depends(auth_manager),
    course=None,
):
    """
    List courses with assignments the caller could import.

    The course-first half of importing: "give me what that course uses" rather
    than "find me one problem set". The book's own course sorts first, since an
    instructor looking for material for their book should not have to search
    for the book itself.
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
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error listing shareable courses: {str(e)}",
        )

    return make_json_response(status=status.HTTP_200_OK, detail=result)


class ImportCoursePayload(BaseModel):
    source_course_id: int
    # Off only when the instructor deliberately wants a second set. Defaulting
    # to skipping is what makes re-running this after the source course adds an
    # assignment useful rather than duplicating everything already taken.
    skip_existing: bool = True


@router.post("/assignments/import_course")
@instructor_role_required()
@with_course()
async def import_course_assignments_endpoint(
    request: Request,
    payload: ImportCoursePayload,
    user=Depends(auth_manager),
    course=None,
):
    """
    Import every importable assignment from one course into the caller's.

    Each assignment goes through the same path as a single import, so the
    sharing rules, name de-duplication and cross-book reading handling are
    identical. Partial success is a normal outcome and is reported as one:
    the response says what came across, what was already here and what failed.
    """
    try:
        result = await import_course_assignments(
            source_course_id=payload.source_course_id,
            target_course=course,
            importing_user=user,
            skip_existing=payload.skip_existing,
        )
    except HTTPException as e:
        return make_json_response(status=e.status_code, detail=e.detail)
    except Exception as e:
        rslogger.error(f"Error importing course {payload.source_course_id}: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error importing course assignments: {str(e)}",
        )

    return make_json_response(
        status=status.HTTP_201_CREATED,
        detail={
            "status": "success",
            "imported": result.imported,
            "skipped_existing": result.skipped_existing,
            "skipped_readings": result.skipped_readings,
            "failed": result.failed,
            "duedate_not_shifted": result.duedate_not_shifted,
            "retired_exercises": result.retired_exercises,
        },
    )


class CreateDatafilePayload(BaseModel):
    filename: str
    main_code: str


@router.get("/datafiles")
@instructor_role_required()
@with_course()
async def get_datafiles(
    request: Request,
    course=None,
):
    """
    Fetch all datafiles for a course.
    Fetches from both base_course and current course_name to support derived courses.
    """
    try:
        datafiles = await fetch_all_datafiles(course.base_course, course.course_name)

        # Convert to dictionaries for JSON response
        datafiles_list = []
        for df in datafiles:
            if df is not None:
                datafiles_list.append(
                    {
                        "id": df.id,
                        "acid": df.acid,
                        "filename": df.filename,
                        "course_id": df.course_id,
                        "owner": df.owner,
                        "main_code": (
                            df.main_code[:100] + "..."
                            if df.main_code and len(df.main_code) > 100
                            else df.main_code
                        ),  # Truncate for list view
                    }
                )

        return make_json_response(
            status=status.HTTP_200_OK,
            detail={"datafiles": datafiles_list},
        )
    except Exception as e:
        rslogger.error(f"Error fetching datafiles: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error fetching datafiles: {str(e)}",
        )


@router.post("/datafile")
@instructor_role_required()
@with_course()
async def create_datafile(
    request: Request,
    request_data: CreateDatafilePayload,
    course=None,
):
    """
    Create or update a datafile in the source_code table.
    Saves to the current course (course_name), not the base_course.

    The unique constraint is: filename + owner + course_id.
    The acid is generated based on these three values.
    """
    try:
        # Get the current user (owner)
        user = request.state.user
        if not user:
            return make_json_response(
                status=status.HTTP_401_UNAUTHORIZED,
                detail="User not authenticated",
            )
        owner = user.username

        # Check if a datafile with the same filename, owner, and course already exists
        exists = await check_datafile_exists(
            filename=request_data.filename,
            owner=owner,
            course_id=course.course_name,
        )

        if exists:
            return make_json_response(
                status=status.HTTP_409_CONFLICT,
                detail=f"A datafile with filename '{request_data.filename}' already exists for this course. Please use a different filename.",
            )

        # Generate acid based on filename, owner, and course
        acid = generate_datafile_acid(
            filename=request_data.filename,
            owner=owner,
            course_id=course.course_name,
        )

        await update_source_code(
            acid=acid,
            filename=request_data.filename,
            course_id=course.course_name,
            main_code=request_data.main_code,
            owner=owner,
        )

        return make_json_response(
            status=status.HTTP_201_CREATED,
            detail={"status": "success", "acid": acid},
        )
    except Exception as e:
        rslogger.error(f"Error creating datafile: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error creating datafile: {str(e)}",
        )


class UpdateDatafilePayload(BaseModel):
    acid: str
    main_code: str


@router.put("/datafile")
@instructor_role_required()
@with_course()
async def update_datafile_endpoint(
    request: Request,
    request_data: UpdateDatafilePayload,
    course=None,
):
    """
    Update an existing datafile in the source_code table.
    Only the owner of the datafile can update it.
    Note: Filename cannot be changed after creation.
    """
    try:
        # Get the current user
        user = request.state.user
        if not user:
            return make_json_response(
                status=status.HTTP_401_UNAUTHORIZED,
                detail="User not authenticated",
            )

        # Fetch the datafile to verify ownership
        datafile = await fetch_datafile_by_acid(
            acid=request_data.acid,
            course_id=course.course_name,
        )

        if not datafile:
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail=f"Datafile with acid '{request_data.acid}' not found",
            )

        # Check ownership
        if datafile.owner != user.username:
            return make_json_response(
                status=status.HTTP_403_FORBIDDEN,
                detail="You are not the owner of this datafile and cannot edit it",
            )

        # Update the datafile (only main_code, filename cannot be changed)
        success = await update_datafile(
            acid=request_data.acid,
            course_id=course.course_name,
            main_code=request_data.main_code,
        )

        if success:
            return make_json_response(
                status=status.HTTP_200_OK,
                detail={"status": "success"},
            )
        else:
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail="Datafile not found",
            )
    except Exception as e:
        rslogger.error(f"Error updating datafile: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error updating datafile: {str(e)}",
        )


@router.delete("/datafile/{acid}")
@instructor_role_required()
@with_course()
async def delete_datafile_endpoint(
    request: Request,
    acid: str,
    course=None,
):
    """
    Delete a datafile from the source_code table.
    Only the owner of the datafile can delete it.
    """
    try:
        # Get the current user
        user = request.state.user
        if not user:
            return make_json_response(
                status=status.HTTP_401_UNAUTHORIZED,
                detail="User not authenticated",
            )

        # Fetch the datafile to verify ownership
        datafile = await fetch_datafile_by_acid(
            acid=acid,
            course_id=course.course_name,
        )

        if not datafile:
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail=f"Datafile with acid '{acid}' not found",
            )

        # Check ownership
        if datafile.owner != user.username:
            return make_json_response(
                status=status.HTTP_403_FORBIDDEN,
                detail="You are not the owner of this datafile and cannot delete it",
            )

        # Delete the datafile
        success = await delete_datafile(
            acid=acid,
            course_id=course.course_name,
        )

        if success:
            return make_json_response(
                status=status.HTTP_200_OK,
                detail={"status": "success"},
            )
        else:
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail="Datafile not found",
            )
    except Exception as e:
        rslogger.error(f"Error deleting datafile: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error deleting datafile: {str(e)}",
        )


@router.get("/datafile/{acid}")
@instructor_role_required()
@with_course()
async def get_datafile_endpoint(
    request: Request,
    acid: str,
    course=None,
):
    """
    Get a single datafile by its acid.
    Returns full content (not truncated like the list endpoint).
    """
    try:
        datafile = await fetch_datafile_by_acid(
            acid=acid,
            course_id=course.course_name,
        )

        if not datafile:
            return make_json_response(
                status=status.HTTP_404_NOT_FOUND,
                detail=f"Datafile with acid '{acid}' not found",
            )

        # Get current user to determine if they are the owner
        user = request.state.user
        is_owner = user and datafile.owner == user.username

        return make_json_response(
            status=status.HTTP_200_OK,
            detail={
                "id": datafile.id,
                "acid": datafile.acid,
                "filename": datafile.filename,
                "course_id": datafile.course_id,
                "owner": datafile.owner,
                "main_code": datafile.main_code,
                "is_owner": is_owner,
            },
        )
    except Exception as e:
        rslogger.error(f"Error fetching datafile: {e}")
        return make_json_response(
            status=status.HTTP_400_BAD_REQUEST,
            detail=f"Error fetching datafile: {str(e)}",
        )


# Comment prefix by language, used when sharing instructor scratch code.
BROADCAST_COMMENT_MAP = {
    "sql": "--",
    "python": "#",
    "java": "//",
    "javascript": "//",
    "c": "//",
    "cpp": "//",
}


class BroadcastCodeRequest(BaseModel):
    divid: str
    code: str
    lang: str


@router.post("/broadcast_code")
@instructor_role_required()
@with_course()
async def broadcast_code(
    request_data: BroadcastCodeRequest,
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Share the instructor's scratch activecode with every student in the course by
    inserting a copy into each student's saved code for the given activecode (divid).

    Ported from the legacy web2py ``ajax/broadcast_code`` endpoint.
    """
    students = await fetch_users_for_course(course.course_name)
    prefix = BROADCAST_COMMENT_MAP.get(request_data.lang, "#")
    now = canonical_utcnow()
    shared_code = (
        f"{prefix} Instructor shared code on {now.date()}\n{request_data.code}"
    )

    share_count = 0
    for student in students:
        if student.id == user.id:
            continue
        try:
            await create_code_entry(
                CodeValidator(
                    sid=student.username,
                    acid=request_data.divid,
                    code=shared_code,
                    emessage="",
                    timestamp=now,
                    course_id=course.id,
                    language=request_data.lang,
                    comment="Instructor shared code",
                )
            )
        except Exception as e:
            rslogger.error(f"Failed to insert instructor code: {e}")
            return make_json_response(
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={"mess": "failed"},
            )
        share_count += 1

    return JSONResponse(content={"mess": "success", "share_count": share_count})
