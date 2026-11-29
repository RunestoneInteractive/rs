# *************************
# |docname| - Peer Instruction API
# *************************
# This module implements the Peer Instruction API for both instructors and students
#
# Imports
# =======
# These are listed in the order prescribed by `PEP 8`_.
#
# Standard library
# ----------------
import datetime
import html as html_module
import json
import random
import re
import sys
from typing import Optional

import pandas as pd
import redis.asyncio as aioredis

# Third-party imports
# -------------------
from fastapi import APIRouter, Body, Depends, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from rsptx.ai_helpers.api_token import fetch_llm_token
from rsptx.auth.session import auth_manager, is_instructor
from rsptx.configuration import settings
from rsptx.db.async_session import async_session
from rsptx.db.crud.assignment import is_assignment_visible_to_students
from rsptx.db.crud import (
    count_distinct_student_answers,
    count_peer_messages,
    create_useinfo_entry,
    create_user_experiment_entry,
    fetch_all_course_attributes,
    fetch_assignment_questions,
    fetch_assignments,
    fetch_course_students,
    fetch_deadline_exception,
    fetch_last_useinfo_peergroup,
    fetch_lti_version,
    fetch_one_assignment,
    fetch_question,
    fetch_recent_student_answers,
    fetch_student_answers_in_timerange,
    fetch_user_experiment,
    fetch_user_experiment_sids,
    replace_user_experiment_entries,
    update_assignment,
)
from rsptx.db.models import Useinfo, UseinfoValidation
from .course_guard import assignment_course_redirect
from rsptx.endpoint_validators import instructor_role_required, with_course
from rsptx.grading_helpers.core import check_for_exceptions

# Local application imports
# -------------------------
from rsptx.logging import rslogger
from rsptx.response_helpers.core import (
    get_webpack_static_imports,
)
from rsptx.templates import get_shared_templates

# Analogy themes for async LLM mode
# ==================================
PI_THEMES = [
    {
        "id": "family_tree",
        "label": "Family Tree",
        "description": "parents, children, and ancestors",
    },
    {
        "id": "geographic",
        "label": "Geographic Hierarchy",
        "description": "countries, states, and cities",
    },
    {
        "id": "html_dom",
        "label": "HTML/DOM Tree",
        "description": "nested tags on a web page",
    },
    {
        "id": "university",
        "label": "Organizational Hierarchy",
        "description": "departments, managers, and staff",
    },
    {
        "id": "apartment",
        "label": "Apartment Building",
        "description": "floors, units, and rooms",
    },
    {
        "id": "grocery",
        "label": "Grocery Store",
        "description": "aisles, sections, and shelves",
    },
    {
        "id": "airport",
        "label": "Airport",
        "description": "terminals, gates, and flights",
    },
    {
        "id": "discord",
        "label": "Discord Server",
        "description": "servers, categories, and channels",
    },
    {
        "id": "video_game",
        "label": "Video Game World",
        "description": "worlds, levels, and areas",
    },
    {
        "id": "music_library",
        "label": "Music Library",
        "description": "artists, albums, and tracks",
    },
    {
        "id": "audio_production",
        "label": "Audio Production",
        "description": "projects, tracks, and clips",
    },
    {
        "id": "kitchen",
        "label": "Kitchen Storage",
        "description": "cabinets, shelves, and containers",
    },
]
THEME_BY_ID = {t["id"]: t for t in PI_THEMES}

# Routing
# =======
router = APIRouter(
    prefix="/peer",
    tags=["peer"],
)

rslogger.info("Registering peer instruction API routes")

# Redis
# =====
# One shared asyncio client for the whole process. The handlers used to build a
# synchronous client per request, so every peer request opened a fresh TCP
# connection (and did a blocking DNS lookup) on the event loop, and make_pairs
# made one blocking round trip per student.
_redis: Optional[aioredis.Redis] = None


def peer_redis() -> aioredis.Redis:
    """The process's shared Redis client; connects lazily on first use."""
    global _redis
    if _redis is None:
        _redis = aioredis.from_url(settings.redis_uri)
    return _redis


async def close_peer_redis() -> None:
    """Close the shared client. Called from the app's lifespan on shutdown."""
    global _redis
    if _redis is not None:
        # redis-py 5 renamed close() to aclose(); 4.x only has close().
        closer = getattr(_redis, "aclose", None) or _redis.close
        await closer()
        _redis = None


# Instructor Routes
# =================


@router.get("/instructor", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_peer_instructor(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Display the peer instruction instructor interface showing all peer assignments.
    """
    rslogger.info(f"Rendering peer instructor page for course: {course.course_name}")
    templates = get_shared_templates()

    # Fetch all peer assignments for the course
    all_assignments = await fetch_assignments(course.course_name, fetch_all=True)
    # Filter for peer assignments only
    assignments = [a for a in all_assignments if a.is_peer or a.kind == "Peer"]

    # Sort by due date (most recent first)
    assignments.sort(
        key=lambda x: x.duedate if x.duedate else datetime.datetime.min, reverse=True
    )

    # Whether students can see each assignment right now, honoring visible_on
    # and hidden_on as well as the visible flag (same rule as chooseAssignment)
    visibility_map = {a.id: is_assignment_visible_to_students(a) for a in assignments}

    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": True,
        "assignments": assignments,
        "visibility_map": visibility_map,
        "settings": settings,
    }

    return templates.TemplateResponse(
        request, "assignment/instructor/peer_instructor.html", context
    )


@router.get("/instructor/dashboard", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_peer_dashboard(
    request: Request,
    assignment_id: int,
    next: Optional[str] = None,
    groupsize: Optional[str] = None,
    user=Depends(auth_manager),
    course=None,
):
    """
    Display the peer instruction dashboard for a specific assignment.
    This is where instructors control the flow of peer instruction.
    """
    rslogger.info(f"Peer dashboard for assignment {assignment_id}, next={next}")
    templates = get_shared_templates()

    # Fetch the assignment
    assignment = await fetch_one_assignment(assignment_id)

    # Handle question navigation
    if next == "Reset":
        rslogger.info("Resetting to first question")
        assignment.current_index = 0
        await update_assignment(assignment, pi_update=True)
    elif next == "Next":
        rslogger.info("Advancing to next question")
        new_idx = (assignment.current_index or 0) + 1
        rslogger.info(f"New index: {new_idx}")
        assignment.current_index = new_idx
        await update_assignment(assignment, pi_update=True)
    elif next == "Previous":
        rslogger.info("Going back to previous question")
        assignment.current_index = max((assignment.current_index or 0) - 1, 0)
        await update_assignment(assignment, pi_update=True)

    # Get all questions for this assignment
    questions_result = await fetch_assignment_questions(assignment_id)
    questions = []
    for row in questions_result:
        question = row.Question
        questions.append(question)

    # Get current question based on assignment's current_index
    current_idx = (
        assignment.current_index if assignment.current_index is not None else 0
    )
    num_questions = len(questions)

    if current_idx >= num_questions:
        current_idx = num_questions - 1 if questions else 0

    current_question = questions[current_idx] if questions else None
    is_last = current_idx == num_questions - 1
    current_qnum = current_idx + 1

    if not current_question:
        return JSONResponse(
            status_code=404,
            content={"detail": "No questions found for this assignment"},
        )

    # Fetch course attributes
    course_attrs = await fetch_all_course_attributes(course.id)
    latex_macros = course_attrs.get("latex_macros", "")
    enable_ab = course_attrs.get("enable_ab", False)
    if not groupsize:
        groupsize = course_attrs.get("groupsize", "3")

    # Check if LTI is enabled
    lti_version = await fetch_lti_version(course.id)
    is_lti = lti_version is not None

    # Log the start_question event

    log_entry = UseinfoValidation(
        sid=user.username,
        course_id=course.course_name,
        div_id=current_question.name,
        event="peer",
        act="start_question",
        timestamp=datetime.datetime.utcnow(),
    )
    await create_useinfo_entry(log_entry)

    # Initialize Redis state and publish enableNext message
    import os

    try:
        mess = {
            "sender": user.username,
            "type": "control",
            "message": "enableNext",
            "broadcast": True,
            "course_name": course.course_name,
            "div_id": current_question.name,
            "assignment_id": assignment_id,
        }
        async with peer_redis().pipeline(transaction=False) as pipe:
            pipe.hset(f"{course.course_name}_state", "mess_count", "0")
            pipe.publish("peermessages", json.dumps(mess))
            pipe.hset(f"{course.course_name}_state", "current_phase", json.dumps(mess))
            pipe.delete(f"assignment_{assignment_id}_state")
            await pipe.execute()
    except Exception as e:
        rslogger.error(f"Error initializing Redis: {e}")

    # Get peer.js mtime for cache busting
    import random

    site_packages_path = sys.path[0]
    peer_js_path = os.path.join(
        site_packages_path, "rsptx/templates/staticAssets", "js", "peer.js"
    )

    try:
        peer_mtime = str(int(os.path.getmtime(peer_js_path)))
    except (FileNotFoundError, AttributeError):
        peer_mtime = str(random.randrange(10000))

    wp_assets = get_webpack_static_imports(course)

    context = {
        "request": request,
        "course": course,
        "user": user,
        "assignment_id": assignment_id,
        "assignment_name": assignment.name,
        "current_question": current_question,
        "all_questions": questions,
        "current_qnum": current_qnum,
        "num_questions": num_questions,
        "is_instructor": True,
        "is_last": is_last,
        "peer_async_visible": bool(assignment.peer_async_visible),
        "lti": is_lti,
        "latex_macros": latex_macros,
        "enable_ab": enable_ab,
        "groupsize": groupsize,
        "peer_mtime": peer_mtime,
        "settings": settings,
        "wp_imports": wp_assets,
    }

    return templates.TemplateResponse(
        request, "assignment/instructor/peer_dashboard.html", context
    )


@router.get("/instructor/extra", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_peer_extra(
    request: Request,
    assignment_id: int,
    user=Depends(auth_manager),
    course=None,
):
    """
    Instructor-only view showing live percent-correct for the current question.
    Meant to be opened on a separate device so students can't see it.
    """
    rslogger.info(f"Peer extra info for assignment {assignment_id}")
    templates = get_shared_templates()

    assignment = await fetch_one_assignment(assignment_id)
    questions_result = await fetch_assignment_questions(assignment_id)
    questions = [q.Question for q in questions_result]

    current_idx = (
        assignment.current_index if assignment.current_index is not None else 0
    )
    if current_idx >= len(questions):
        current_idx = len(questions) - 1 if questions else 0
    current_question = questions[current_idx] if questions else None

    if not current_question:
        return JSONResponse(
            status_code=404,
            content={"detail": "No questions found for this assignment"},
        )

    context = {
        "request": request,
        "course": course,
        "user": user,
        "assignment_id": assignment_id,
        "current_question": current_question,
        "is_instructor": True,
    }

    return templates.TemplateResponse(
        request, "assignment/instructor/peer_extra.html", context
    )


@router.get("/instructor/review", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_peer_review(
    request: Request,
    assignment_id: int,
    user=Depends(auth_manager),
    course=None,
):
    """
    Review peer instruction results and student interactions.
    """
    rslogger.info(
        f"Peer review for assignment {assignment_id} - not yet implemented, redirecting"
    )

    return RedirectResponse(
        url=f"/assignment/instructor/reviewPeerAssignment?assignment_id={assignment_id}"
    )


# Student Routes
# ==============


@router.get("/student", response_class=HTMLResponse)
@with_course()
async def get_peer_student(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Display the peer instruction student interface showing available peer assignments.
    """
    rslogger.info(f"Rendering peer student page for user: {user.username}")
    templates = get_shared_templates()

    # Fetch peer assignments that are visible now; the SQL filter honors
    # visible_on and hidden_on as well as the visible flag.
    assignments = await fetch_assignments(
        course.course_name, is_peer=True, is_visible=True
    )
    # A student granted a visibility exception sees the assignment even when
    # it is hidden for everyone else. (allowLink only permits the direct link,
    # so it does not add the assignment to the list.)
    accommodations = await fetch_deadline_exception(
        course.id, user.username, fetch_all=True
    )
    exception_ids = {a.assignment_id for a in accommodations if a.visible}
    if exception_ids:
        all_peer = await fetch_assignments(course.course_name, is_peer=True)
        assignments = list(assignments) + [
            a
            for a in all_peer
            if a.id in exception_ids and not is_assignment_visible_to_students(a)
        ]

    # Sort by due date (most recent first)
    assignments.sort(
        key=lambda x: x.duedate if x.duedate else datetime.datetime.min, reverse=True
    )

    context = {
        "course": course,
        "user": user,
        "request": request,
        "is_instructor": False,
        "assignments": assignments,
        "settings": settings,
    }

    return templates.TemplateResponse(
        request, "assignment/student/peer_student.html", context
    )


@router.get("/student/question", response_class=HTMLResponse)
@with_course()
async def get_peer_question(
    request: Request,
    assignment_id: int,
    user=Depends(auth_manager),
    course=None,
):
    """
    Display the current peer instruction question for in-class participation.
    """
    rslogger.info(f"Peer question for assignment {assignment_id}, user {user.username}")
    templates = get_shared_templates()

    # Fetch the assignment and its questions
    assignment = await fetch_one_assignment(assignment_id)
    if not assignment:
        return JSONResponse(status_code=404, content={"detail": "Assignment not found"})

    # A direct link carries only the assignment id, so make sure it belongs to
    # the student's active course before letting them answer (issue #1494).
    wrong_course = await assignment_course_redirect(
        user,
        course,
        assignment,
        f"/assignment/peer/student/question?assignment_id={assignment_id}",
    )
    if wrong_course:
        return wrong_course

    # Hidden assignments are off limits except to instructors and students
    # granted an exception, the same rule doAssignment applies.
    if not is_assignment_visible_to_students(assignment):
        deadline_exception = await check_for_exceptions(user, assignment_id)
        if not (
            await is_instructor(request, user=user)
            or deadline_exception.visible
            or deadline_exception.allowLink
        ):
            rslogger.warning(
                f"Attempt to access invisible peer assignment {assignment_id} by {user.username}"
            )
            return RedirectResponse("/assignment/peer/student")

    # Get all questions for this assignment
    questions_result = await fetch_assignment_questions(assignment_id)
    questions = []
    for row in questions_result:
        question = row.Question
        questions.append(question)

    # Get the current question based on assignment's current_index
    current_idx = (
        assignment.current_index if assignment.current_index is not None else 0
    )
    rslogger.debug(f"Current index: {current_idx}, Questions count: {len(questions)}")
    if current_idx >= len(questions):
        current_idx = len(questions) - 1 if questions else 0

    current_question = questions[current_idx] if questions else None

    if not current_question:
        return JSONResponse(
            status_code=404,
            content={"detail": "No questions found for this assignment"},
        )

    # Fetch course attributes for latex_macros
    course_attrs = await fetch_all_course_attributes(course.id)
    latex_macros = course_attrs.get("latex_macros", "")

    # Get peer.js mtime for cache busting
    import os
    import random

    # find the path to site-packages

    site_packages_path = sys.path[0]

    peer_js_path = os.path.join(
        site_packages_path, "rsptx/templates/staticAssets", "js", "peer.js"
    )
    try:
        peer_mtime = str(int(os.path.getmtime(peer_js_path)))
    except (FileNotFoundError, AttributeError):
        peer_mtime = str(random.randrange(10000))

    wp_assets = get_webpack_static_imports(course)
    context = {
        "request": request,
        "course": course,
        "user": user,
        "assignment_id": assignment_id,
        "assignment_name": assignment.name,
        "current_question": current_question,
        "latex_macros": latex_macros,
        "peer_mtime": peer_mtime,
        "settings": settings,
        "wp_imports": wp_assets,
    }

    return templates.TemplateResponse(
        request, "assignment/student/peer_question.html", context
    )


async def _has_vote1_async(div_id: str, sid: str) -> bool:
    from sqlalchemy import select

    async with async_session() as session:
        query = (
            select(Useinfo)
            .where(
                (Useinfo.event == "mChoice")
                & (Useinfo.sid == sid)
                & (Useinfo.div_id == div_id)
                & Useinfo.act.like("%vote1")
            )
            .order_by(Useinfo.id.desc())
            .limit(1)
        )
        result = await session.execute(query)
        return result.scalar() is not None


async def _has_reflection_async(div_id: str, sid: str) -> bool:
    from sqlalchemy import select

    async with async_session() as session:
        query = (
            select(Useinfo)
            .where(
                (Useinfo.event == "reflection")
                & (Useinfo.sid == sid)
                & (Useinfo.div_id == div_id)
            )
            .order_by(Useinfo.id.desc())
            .limit(1)
        )
        result = await session.execute(query)
        return result.scalar() is not None


async def _llm_enabled_async(course_id: int) -> bool:
    return await fetch_llm_token(course_id, "peer") is not None


async def _llm_chat_async(
    course_id: int, messages: list, *, temperature: float, max_tokens: int, timeout
) -> Optional[str]:
    """
    Send messages to the course's LLM provider (see rsptx.ai_helpers) and return
    the reply, or None if the course has no API token.
    """
    token = await fetch_llm_token(course_id, "peer")
    if token is None:
        return None
    # no retries: a student is waiting on the reply. The context manager
    # closes the client's connections even when the request fails.
    async with token.async_client(timeout=timeout, max_retries=0) as client:
        response = await client.chat.completions.create(
            **token.request_params(
                messages=messages, temperature=temperature, max_tokens=max_tokens
            )
        )
    rslogger.warning(f"PEER LLM CALL | provider={token.provider} | model={token.model}")
    return response.choices[0].message.content.strip()


# Async PI study conditions
# =========================
# Condition 0 discusses with the LLM peer, condition 1 reads saved classmate
# justifications. The mapping is deliberate: adding a condition later means
# adding to this dict, not editing the page.
ASYNC_CONDITION_MODES = {0: "llm", 1: "standard"}


def resolve_study_mode(question_async_mode: str, condition: Optional[int]) -> str:
    """Return the mode a student in the study gets, given their condition.

    With no condition to serve -- the assignment is not in a study, the course
    toggle is off, or the lookup failed -- the question's own mode stands, so
    an assignment outside the study is untouched by any of this.
    """
    if condition is None:
        return question_async_mode
    return ASYNC_CONDITION_MODES.get(condition, question_async_mode)


def async_condition_experiment_id(assignment_id: int) -> str:
    """Name the experiment a student's async PI condition is stored under.

    Keyed on the assignment, not the question, so a student stays in one
    condition for every question in that assignment (a between-subjects
    design), while a later assignment randomizes independently.
    """
    return f"async_pi_cond_{assignment_id}"


async def _async_condition_for(sid: str, assignment_id: int) -> Optional[int]:
    """Return this student's condition for an assignment, assigning on first visit.

    Reuses the ``user_experiment`` table that the book server's A/B question
    selection already uses, so the assignment is server side and survives a
    different browser or cleared cookies.

    :return: the condition number, or ``None`` if it could not be determined.
    """
    experiment_id = async_condition_experiment_id(assignment_id)
    try:
        condition = await fetch_user_experiment(sid, experiment_id)
        if condition is None:
            condition = random.randrange(len(ASYNC_CONDITION_MODES))
            await create_user_experiment_entry(sid, experiment_id, condition)
            stored = await fetch_user_experiment(sid, experiment_id)
            if stored is not None:
                condition = stored
            rslogger.info(
                f"async PI: assigned {sid} to condition {condition} for {experiment_id}"
            )
        return condition
    except Exception:
        # Never block a student from working because assignment failed; the
        # caller falls back to the question's own configured mode.
        rslogger.exception(f"Failed to resolve async PI condition for {sid}")
        return None


@router.get("/student/async", response_class=HTMLResponse)
@with_course()
async def get_peer_async(
    request: Request,
    assignment_id: int,
    question_num: int = 1,
    user=Depends(auth_manager),
    course=None,
):

    import os
    import random

    rslogger.info(
        f"Peer async for assignment {assignment_id}, question {question_num}, user {user.username}"
    )
    templates = get_shared_templates()

    assignment = await fetch_one_assignment(assignment_id)
    if not assignment:
        return JSONResponse(status_code=404, content={"detail": "Assignment not found"})

    wrong_course = await assignment_course_redirect(
        user,
        course,
        assignment,
        f"/assignment/peer/student/async?assignment_id={assignment_id}"
        f"&question_num={question_num}",
    )
    if wrong_course:
        return wrong_course

    if not assignment.peer_async_visible:
        return JSONResponse(
            status_code=403,
            content={
                "message": "After-class peer instruction is not available for this assignment"
            },
        )

    qa_pairs = list(await fetch_assignment_questions(assignment_id))
    questions = [q.Question for q in qa_pairs]
    total_questions = len(questions)

    idx = question_num - 1
    if not questions or idx >= total_questions:
        all_done = True
        current_question = None
        aq = None
    else:
        all_done = False
        current_question = questions[idx]
        aq = qa_pairs[idx][1]

    has_vote1 = False
    has_reflection = False
    if current_question:
        has_vote1 = await _has_vote1_async(current_question.name, user.username)
        has_reflection = await _has_reflection_async(
            current_question.name, user.username
        )

    course_attrs = await fetch_all_course_attributes(course.id)
    latex_macros = course_attrs.get("latex_macros", "")
    enable_likert = course_attrs.get("enable_likert", "false") == "true"

    async_llm_modes_enabled = (
        course_attrs.get("enable_async_llm_modes", "false") == "true"
    )
    has_api_token = await _llm_enabled_async(course.id)
    question_async_mode = (
        (getattr(aq, "async_mode", None) or "standard") if aq else "standard"
    )

    # On an assignment in the study, the student's assigned condition decides
    # the mode instead of whatever each question is set to, so they see one
    # condition across the whole assignment. Assignments outside the study, and
    # every course without the toggle on, are untouched.
    async_conditions_enabled = (
        course_attrs.get("enable_async_conditions", "false") == "true"
    )
    async_condition = None
    if async_conditions_enabled and bool(assignment.async_study):
        async_condition = await _async_condition_for(user.username, assignment_id)
    question_async_mode = resolve_study_mode(question_async_mode, async_condition)

    if async_llm_modes_enabled or async_condition is not None:
        question_use_llm = question_async_mode in ("llm", "analogies")
        llm_enabled = question_use_llm and has_api_token
    else:
        llm_enabled = has_api_token

    if not llm_enabled:
        pi_mode = "standard"
    elif question_async_mode == "analogies":
        pi_mode = "personalized_llm"
    else:
        pi_mode = "generic_llm"

    try:
        await create_useinfo_entry(
            UseinfoValidation(
                course_id=course.course_name,
                sid=user.username,
                div_id=current_question.name if current_question else "",
                event="pi_mode",
                act=json.dumps(
                    {
                        "mode": pi_mode,
                        "condition": async_condition,
                        "experiment_id": async_condition_experiment_id(assignment_id),
                    }
                    if async_condition is not None
                    else {"mode": pi_mode}
                ),
                timestamp=datetime.datetime.utcnow(),
            )
        )
    except Exception:
        rslogger.exception("Failed to log pi_mode for peer_async")

    site_packages_path = sys.path[0]
    peer_js_path = os.path.join(
        site_packages_path, "rsptx/templates/staticAssets", "js", "peer.js"
    )
    try:
        peer_mtime = str(int(os.path.getmtime(peer_js_path)))
    except (FileNotFoundError, AttributeError):
        peer_mtime = str(random.randrange(10000))

    wp_assets = get_webpack_static_imports(course)

    context = {
        "request": request,
        "course": course,
        "user": user,
        "course_id": course.course_name,
        "assignment_id": assignment_id,
        "assignment_name": assignment.name,
        "current_question": current_question,
        "nextQnum": question_num + 1,
        "total_questions": total_questions,
        "is_last_question": question_num >= total_questions,
        "all_done": all_done,
        "has_vote1": has_vote1,
        "has_reflection": has_reflection,
        "llm_enabled": llm_enabled,
        "async_mode": question_async_mode,
        "enable_likert": enable_likert,
        "pi_themes_json": json.dumps(PI_THEMES),
        "llm_reply": None,
        "latex_macros": latex_macros,
        "peer_mtime": peer_mtime,
        "is_instructor": False,
        "student_page": True,
        "settings": settings,
        "wp_imports": wp_assets,
    }

    return templates.TemplateResponse(
        request, "assignment/student/peer_async.html", context
    )


def parse_peergroup_members(act: str, sid: str) -> set[str]:
    try:
        _, members = act.split(":", 1)
    except (AttributeError, ValueError):
        return set()

    group = {m.strip() for m in members.split(",") if m.strip()}
    if sid:
        group.add(sid)
    return group


def split_ab_conditions(
    answerers: list[str],
    in_person_groups: list[set[str]],
    rng: random.Random = random,
) -> tuple[list[str], list[str]]:
    """Split answering students into the verbal (in-person) and chat conditions
    for an A/B peer-instruction experiment.

    Students recorded in the same verbal-discussion group share a single
    condition so that verbal partners are never split into text chat. The full
    recorded group is kept, including partners who did not vote on this question,
    so a non-voting partner is still assigned the same condition.

    :param answerers: students who voted on this question, in the order they
        should be considered when forming clusters (callers typically shuffle).
    :param in_person_groups: recorded verbal-discussion groups, each a set of
        student ids, derived from prior ``peergroup`` useinfo events.
    :param rng: random source; injectable so tests can pass a seeded
        ``random.Random`` for deterministic results. Defaults to the module's
        ``random``.
    :return: ``(peeps_in_person, peeps_in_chat)`` — disjoint lists of student
        ids assigned to the verbal and chat conditions respectively.
    """

    # Build connected components over all recorded verbal groups using union-find
    # so that transitively-linked students (e.g. {A,B} and {B,C} recorded
    # separately) always land in the same cluster. A per-seed union approach
    # would make C a singleton when A is seeded first (issue #1261).
    parent: dict[str, str] = {}

    def _find(x: str) -> str:
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def _union(a: str, b: str) -> None:
        parent[_find(a)] = _find(b)

    for grp in in_person_groups:
        members = list(grp)
        for m in members[1:]:
            _union(members[0], m)

    # Group answerers into their connected component. Non-voting recorded
    # partners are included so they stay in the same condition as their group.
    component: dict[str, list[str]] = {}
    for p in answerers:
        root = _find(p)
        component.setdefault(root, []).append(p)
    for grp in in_person_groups:
        for m in grp:
            if m not in parent:
                continue
            root = _find(m)
            if root in component and m not in component[root]:
                component[root].append(m)
    clusters: list[list[str]] = [sorted(v) for v in component.values()]

    # Assign clusters to conditions with an approximately balanced (~50/50)
    # split rather than an independent per-cluster coin flip. Shuffle for
    # randomness, then use a greedy algorithm to place each cluster into
    # whichever condition currently has fewer students. Singletons (no recorded
    # verbal partner) can only go to text chat, since they have no one to
    # discuss with verbally.
    rng.shuffle(clusters)
    peeps_in_person: list[str] = []
    peeps_in_chat: list[str] = []
    for grp in clusters:
        if len(grp) == 1:
            peeps_in_chat.extend(grp)
            continue
        if len(peeps_in_person) <= len(peeps_in_chat):
            peeps_in_person.extend(grp)
        else:
            peeps_in_chat.extend(grp)

    # Make sure there is at least one student in each condition whenever that is
    # actually possible (i.e. there is more than one cluster, or a multi-person
    # cluster exists to seed the verbal side).
    multi_clusters = [g for g in clusters if len(g) > 1]
    if not peeps_in_person and multi_clusters:
        promote = multi_clusters[0]
        peeps_in_chat = [s for s in peeps_in_chat if s not in promote]
        peeps_in_person.extend(promote)
    if not peeps_in_chat and len(clusters) > 1:
        demote = clusters[-1]
        peeps_in_person = [s for s in peeps_in_person if s not in demote]
        peeps_in_chat.extend(demote)

    return peeps_in_person, peeps_in_chat


def verbal_partners(
    sid: str,
    in_person_groups: list[set[str]],
    names: dict[str, str],
    present: set[str],
) -> list[str]:
    """Return the display names of everyone ``sid`` should talk to verbally.

    That is every student in any recorded verbal group that includes ``sid``,
    not just the first one, and never ``sid`` themselves. Only students in
    ``present`` (those who voted on this question) are named: the recorded
    groups can be days old, so a past partner may not be in class today.
    Usernames without a display name in ``names`` are shown as the username.
    """
    partners: set[str] = set()
    for grp in in_person_groups:
        if sid in grp:
            partners |= grp
    partners.discard(sid)
    return sorted(names.get(x) or x for x in partners if x in present)


def ab_unassigned_students(
    roster: list[str],
    peeps_in_person: list[str],
    peeps_in_chat: list[str],
    instructor: str,
) -> list[str]:
    """Return the enrolled students the A/B split put in neither condition."""
    assigned = set(peeps_in_person) | set(peeps_in_chat)
    return sorted(
        sid for sid in set(roster) if sid not in assigned and sid != instructor
    )


def late_ab_voters(
    answerers: list[str], in_experiment: set[str], instructor: str
) -> list[str]:
    """Return the students who voted but are in neither A/B condition.

    make_pairs splits only the students who had voted when it ran, so anyone
    who first voted after that (late in Vote 1, or only in Vote 2) has no
    condition recorded.
    """
    return sorted(
        sid for sid in set(answerers) if sid not in in_experiment and sid != instructor
    )


# API Endpoints
# =============


@router.post("/api/make_pairs")
@instructor_role_required()
@with_course()
async def make_pairs(
    request: Request,
    div_id: str = Body(...),
    start_time: str = Body(...),
    group_size: int = Body(2),
    is_ab: bool = Body(False),
    assignment_id: Optional[int] = Body(None),
    user=Depends(auth_manager),
    course=None,
):
    """Create student pairs/groups for peer instruction based on their answers.

    When ``is_ab`` is true, split students into in-person groups (based on prior
    ``peergroup`` useinfo events) and chat groups to support A/B experimentation,
    mimicking the legacy web2py behavior.
    """
    from dateutil.parser import parse

    rslogger.info(f"Making pairs for {div_id}, group_size={group_size}, is_ab={is_ab}")

    try:
        r = peer_redis()
        await r.delete(f"partnerdb_{course.course_name}")

        # Get student answers from the database
        st = parse(start_time)
        start_time_dt = st.replace(tzinfo=None)

        rows = await fetch_recent_student_answers(
            div_id, course.course_name, start_time_dt
        )

        # Create a dictionary of student answers
        sid_ans = {sid: answer for sid, answer, correct in rows}
        peeps = list(sid_ans.keys())

        # Remove instructor if present
        if user.username in peeps:
            peeps.remove(user.username)

        # Shuffle the list of students
        random.shuffle(peeps)

        group_list: list[list[str]] = []
        in_person_groups: list[set[str]] = []
        peeps_in_person: list[str] = []

        # A/B logic: split into in-person vs chat groups using prior peergroup info
        if is_ab:
            # Build in-person groups from last peergroup entries
            useinfos = await fetch_last_useinfo_peergroup(course.course_name)
            in_person_groups = []
            for u in useinfos:
                grp = parse_peergroup_members(u.act, u.sid)
                if grp:
                    in_person_groups.append(grp)

            # Group answering students into their recorded verbal clusters and
            # split those clusters across the two conditions. See
            # split_ab_conditions for the clustering and balancing rules.
            answerers = [p for p in peeps if p in sid_ans]
            peeps_in_person, peeps_in_chat = split_ab_conditions(
                answerers, in_person_groups
            )

            peeps = [p for p in peeps_in_chat if p in sid_ans]
            rslogger.debug(f"FINAL PEEPS IN CHAT = {peeps}")
            rslogger.debug(f"FINAL PEEPS IN PERSON = {peeps_in_person}")

            # Re-running the experiment will randomize it again so that it can clear any previous assignments to keep one unambiguous group per student.
            # Delete + insert now will happen in a single call so re-running stays fast for larger courses.
            experiment_id = f"{div_id}_ab"
            # Record every clustered student in their group's condition, including
            # students whose partner did not vote, so partners always share a condition
            assignments = [(sid, 0) for sid in peeps_in_person] + [
                (sid, 1) for sid in peeps_in_chat
            ]
            await replace_user_experiment_entries(experiment_id, assignments)

        # Chat pairing for the remaining students in `peeps`
        done = len(peeps) == 0
        while not done:
            # Start a new group with one student
            group = [peeps.pop()]

            # Try to add more students to the group with different answers
            for _ in range(group_size - 1):
                if not peeps:
                    break
                first_answer = sid_ans.get(group[0])
                # Find a partner with a different answer if possible
                partner_idx = None
                for idx, p in enumerate(peeps):
                    if sid_ans.get(p) != first_answer:
                        partner_idx = idx
                        break
                if partner_idx is None:
                    partner_idx = 0
                group.append(peeps.pop(partner_idx))

            # If the group only has one student, add them to the previous group
            if len(group) == 1 and group_list:
                group_list[-1].append(group[0])
            else:
                group_list.append(group)

            # Stop if all students have been grouped
            if len(peeps) == 0:
                done = True

        # Create partner dictionary for chat groups
        gdict: dict[str, list[str]] = {}
        for group in group_list:
            for p in group:
                partners = [partner for partner in group if partner != p]
                gdict[p] = partners

        # Save chat groups to Redis. Pipelines below send each batch in one
        # round trip, in order, instead of one round trip per student.
        async with r.pipeline(transaction=False) as pipe:
            for k, v in gdict.items():
                pipe.hset(f"partnerdb_{course.course_name}", k, json.dumps(v))
            pipe.hset(f"{course.course_name}_state", "mess_count", "0")
            await pipe.execute()

        # Broadcast partner information for chat (enableChat).
        # Format matches web2py: "answer" is a JSON dict of {partner_sid: letter_answer}.
        def _to_letter(ans):
            if ans is None:
                return None
            ans = str(ans)
            if ans.isnumeric():
                return chr(65 + int(ans))
            if "," in ans:
                return ",".join([chr(65 + int(x)) for x in ans.split(",")])
            return ans

        # Store per-student phase so reconnecting students catch up to the right UI.
        # Text-chat and verbal (face-chat) students get different phases in A/B mode,
        # so we store per-student under an assignment-scoped key to avoid cross-session bleed.
        state_key = (
            f"assignment_{assignment_id}_state"
            if assignment_id
            else f"{course.course_name}_state"
        )
        async with r.pipeline(transaction=False) as pipe:
            for sid in gdict:
                partners = gdict[sid]
                pdict = {p: _to_letter(sid_ans.get(p)) for p in partners}
                mess = {
                    "type": "control",
                    "from": sid,
                    "to": sid,
                    "message": "enableChat",
                    "broadcast": False,
                    "answer": json.dumps(pdict),
                    "course_name": course.course_name,
                }
                pipe.publish("peermessages", json.dumps(mess))
            for sid in gdict:
                pipe.hset(
                    state_key,
                    sid,
                    json.dumps(
                        {
                            "type": "control",
                            "message": "enableChat",
                            "broadcast": False,
                            "group": display_group,
                            "course_name": course.course_name,
                        }
                    ),
                )
            await pipe.execute()

        # If doing A/B, also send face-chat groups based on in-person groups
        if is_ab and peeps_in_person:
            # Build a map of username -> full name for this course
            from rsptx.db.crud import fetch_course_students

            students = await fetch_course_students(course.id)
            peeps_dict = {
                s.username: f"{getattr(s, 'first_name', '')} {getattr(s, 'last_name', '')}".strip()
                for s in students
            }

            async with r.pipeline(transaction=False) as pipe:
                for p in peeps_in_person:
                    pgroup: set[str] = set()
                    for grp in in_person_groups:
                        if p in grp:
                            pgroup = grp
                            break
                    # Convert usernames to display names when possible
                    display_group = [peeps_dict.get(x, x) for x in pgroup]
                    mess = {
                        "type": "control",
                        "from": p,
                        "to": p,
                        "message": "enableFaceChat",
                        "broadcast": False,
                        "group": display_group,
                        "course_name": course.course_name,
                    }
                    pipe.publish("peermessages", json.dumps(mess))
                    pipe.hset(
                        state_key,
                        p,
                        json.dumps(
                            {
                                "type": "control",
                                "message": "enableFaceChat",
                                "broadcast": False,
                                "course_name": course.course_name,
                            }
                        ),
                    )
                await pipe.execute()

        # Tell every student the split left out why they have no group, e.g. a
        # student whose vote landed after the split because they were
        # reconnecting. Stored per student so a reconnecting student sees it too.
        if is_ab:
            from rsptx.db.crud import fetch_course_students

            roster = [s.username for s in await fetch_course_students(course.id)]
            for sid in ab_unassigned_students(
                roster, peeps_in_person, peeps_in_chat, user.username
            ):
                mess = {
                    "type": "control",
                    "from": sid,
                    "to": sid,
                    "message": "abNoGroup",
                    "broadcast": False,
                    "course_name": course.course_name,
                }
                r.publish("peermessages", json.dumps(mess))
                r.hset(state_key, sid, json.dumps(mess))

        rslogger.info(f"Created {len(group_list)} chat groups (is_ab={is_ab})")
        return JSONResponse(content={"status": "success", "groups": len(group_list)})

    except Exception as e:
        rslogger.error(f"Error making pairs: {e}")
        return JSONResponse(
            status_code=500,
            content={"detail": f"Failed to create pairs: {str(e)}"},
        )


@router.post("/api/ab_late_voters")
@instructor_role_required()
@with_course()
async def ab_late_voters(
    request: Request,
    div_id: str = Body(...),
    start_time: str = Body(...),
    user=Depends(auth_manager),
    course=None,
):
    """Find students who voted after the A/B split ran and log each one.

    The dashboard calls this when Vote 2 stops after an A/B experiment. Each
    late voter gets a ``peer`` useinfo event with act ``ab_excluded_late_vote``
    so the exclusion shows up in the study data.
    """
    from dateutil.parser import parse

    in_experiment = await fetch_user_experiment_sids(f"{div_id}_ab")
    if not in_experiment:
        # no A/B split for this question, so nobody can be late for it
        return JSONResponse(content={"late": []})

    start_time_dt = parse(start_time).replace(tzinfo=None)
    rows = await fetch_recent_student_answers(div_id, course.course_name, start_time_dt)
    late = late_ab_voters([sid for sid, _ans, _c in rows], in_experiment, user.username)

    now = datetime.datetime.utcnow()
    for sid in late:
        await create_useinfo_entry(
            UseinfoValidation(
                sid=sid,
                course_id=course.course_name,
                div_id=div_id,
                event="peer",
                act="ab_excluded_late_vote",
                timestamp=now,
            )
        )
    if late:
        rslogger.info(f"A/B {div_id}: {len(late)} late voters excluded: {late}")
    return JSONResponse(content={"late": late})


@router.post("/api/chart_data")
@instructor_role_required()
@with_course()
async def get_chart_data(
    request: Request,
    div_id: str = Body(...),
    start_time: str = Body(...),
    start_time2: Optional[str] = Body(None),
    num_answers: int = Body(4),
    answer_num: int = Body(1),
    user=Depends(auth_manager),
    course=None,
):
    """
    Get data for visualizing student responses using Vega-Lite.
    """
    from dateutil.parser import parse

    rslogger.info(f"Getting chart data for {div_id}")

    try:
        # Get vote 1 data
        st = parse(start_time)
        start_time_dt = st.replace(tzinfo=None)

        end_time_dt = None
        if start_time2:
            st2 = parse(start_time2)
            end_time_dt = st2.replace(tzinfo=None)

        rows1 = await fetch_student_answers_in_timerange(
            div_id,
            course.course_name,
            start_time_dt,
            end_time_dt,
            exclude_sid=user.username,
        )
        data1 = [{"answer": answer, "rn": 1} for sid, answer in rows1]

        # Get vote 2 data if start_time2 is provided
        data2 = []
        if end_time_dt:
            rows2 = await fetch_student_answers_in_timerange(
                div_id, course.course_name, end_time_dt, exclude_sid=user.username
            )
            data2 = [{"answer": answer, "rn": 2} for sid, answer in rows2]

        # Convert numeric answers to letters
        def to_letter(ans):
            if ans.isnumeric():
                return chr(65 + int(ans))
            elif "," in ans:
                return ",".join([chr(65 + int(x)) for x in ans.split(",")])
            return ans

        for item in data1 + data2:
            item["letter"] = to_letter(item["answer"])

        # Count answers by letter
        df = pd.DataFrame(data1 + data2)
        if df.empty:
            counts = pd.DataFrame({"letter": [], "rn": [], "count": []})
        else:
            counts = df.groupby(["letter", "rn"]).size().reset_index(name="count")

        # Ensure all answer options are represented
        alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        all_options = []
        for vote in [1, 2] if start_time2 else [1]:
            for letter in alpha[:num_answers]:
                if not ((counts["letter"] == letter) & (counts["rn"] == vote)).any():
                    all_options.append({"letter": letter, "rn": vote, "count": 0})

        if all_options:
            counts = pd.concat([counts, pd.DataFrame(all_options)], ignore_index=True)

        # Determine max height for consistent y-axis
        yheight = int(counts["count"].max()) if not counts.empty else 10

        # Build Vega-Lite spec
        vote1_data = counts[counts["rn"] == 1].to_dict("records")

        chart1 = {
            "title": "First Answer",
            "mark": "bar",
            "data": {"values": vote1_data},
            "encoding": {
                "x": {
                    "field": "letter",
                    "type": "nominal",
                    "axis": {"title": "Choice", "labelAngle": 0},
                },
                "y": {
                    "field": "count",
                    "type": "quantitative",
                    "title": "Number of Students",
                    "scale": {"domain": [0, yheight]},
                },
            },
        }

        if start_time2:
            vote2_data = counts[counts["rn"] == 2].to_dict("records")
            chart2 = {
                "title": "Second Answer",
                "mark": "bar",
                "data": {"values": vote2_data},
                "encoding": {
                    "x": {
                        "field": "letter",
                        "type": "nominal",
                        "axis": {"title": "Choice", "labelAngle": 0},
                    },
                    "y": {
                        "field": "count",
                        "type": "quantitative",
                        "title": "Number of Students",
                        "scale": {"domain": [0, yheight]},
                    },
                },
            }
            spec = {"hconcat": [chart1, chart2]}
        else:
            spec = chart1

        return JSONResponse(content=spec)

    except Exception as e:
        rslogger.error(f"Error generating chart data: {e}")
        return JSONResponse(
            status_code=500,
            content={"detail": f"Failed to generate chart data: {str(e)}"},
        )


@router.post("/api/num_answers")
@instructor_role_required()
@with_course()
async def get_num_answers(
    request: Request,
    div_id: str = Body(...),
    start_time: str = Body(...),
    course_name: str = Body(...),
    message_start_time: Optional[str] = Body(None),
    user=Depends(auth_manager),
    course=None,
):
    """
    Get the count of student responses and messages.
    """
    from dateutil.parser import parse

    rslogger.info(f"Getting number of answers for {div_id} {start_time} {course_name}")
    if not start_time:
        return JSONResponse(content={"count": 0, "mess_count": 0})

    st = parse(start_time)
    start_time_dt = st.replace(tzinfo=None)

    try:
        # Count distinct students who answered, excluding the instructor
        # running the session (they may select an answer on the dashboard view)
        answer_count = await count_distinct_student_answers(
            div_id, course_name, start_time_dt, exclude_sid=user.username
        )

        # Messages are counted from the start of the question, not the current
        # vote, so the count doesn't reset to 0 when vote 2 starts
        mess_start_dt = (
            parse(message_start_time).replace(tzinfo=None)
            if message_start_time
            else start_time_dt
        )
        message_count = await count_peer_messages(div_id, course_name, mess_start_dt)

        return JSONResponse(
            content={"count": answer_count, "mess_count": message_count}
        )

    except Exception as e:
        rslogger.error(f"Error counting answers: {e}")
        return JSONResponse(content={"count": 0, "mess_count": 0})


@router.post("/api/percent_correct")
@instructor_role_required()
@with_course()
async def get_percent_correct(
    request: Request,
    div_id: str = Body(...),
    start_time: str = Body(...),
    course_name: str = Body(...),
    user=Depends(auth_manager),
    course=None,
):
    """
    Calculate the percentage of correct answers for the first vote.
    """
    from dateutil.parser import parse

    st = parse(start_time)
    start_time_dt = st.replace(tzinfo=None)

    try:
        rows = await fetch_recent_student_answers(
            div_id, course_name, start_time_dt, exclude_sid=user.username
        )

        if not rows:
            return JSONResponse(content={"pct_correct": 0})

        total = len(rows)
        correct = sum(1 for sid, answer, is_correct in rows if is_correct is True)

        pct_correct = round((correct / total * 100), 1) if total > 0 else 0

        return JSONResponse(content={"pct_correct": pct_correct})

    except Exception as e:
        rslogger.error(f"Error calculating percent correct: {e}")
        return JSONResponse(content={"pct_correct": 0})


@router.post("/api/set_visibility")
@instructor_role_required()
@with_course()
async def set_assignment_visibility(
    request: Request,
    assignment_id: int = Body(..., embed=True),
    visible: bool = Body(..., embed=True),
    user=Depends(auth_manager),
    course=None,
):
    """
    Toggle assignment visibility for students.

    Body JSON: { "assignment_id": number, "visible": boolean }
    """
    try:
        assignment = await fetch_one_assignment(assignment_id)
    except Exception as e:
        rslogger.error(f"Error fetching assignment {assignment_id}: {e}")
        return JSONResponse(status_code=404, content={"detail": "Assignment not found"})

    # Ensure the assignment belongs to this course
    if assignment.course != course.id:
        return JSONResponse(
            status_code=403, content={"detail": "Assignment not in this course"}
        )

    # An explicit toggle overrides any schedule, matching the assignment
    # builder's plain "visible"/"hidden" modes. Leaving visible_on or hidden_on
    # in place would let the schedule contradict the toggle.
    assignment.visible = visible
    assignment.visible_on = None
    assignment.hidden_on = None
    try:
        await update_assignment(assignment, pi_update=True)
    except Exception as e:
        rslogger.error(f"Error updating assignment visibility: {e}")
        return JSONResponse(
            status_code=400, content={"detail": "Failed to update visibility"}
        )

    return JSONResponse(
        status_code=200,
        content={
            "status": "success",
            "assignment_id": assignment_id,
            "visible": visible,
        },
    )


@router.post("/api/publish_message")
@with_course()
async def publish_message(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Publish a message to the Redis pub/sub for peer instruction.
    Used for both text chat and control messages.
    """
    from rsptx.auth.session import is_instructor

    try:
        data = await request.json()
    except ValueError:
        return JSONResponse(
            status_code=400,
            content={"detail": "Invalid JSON request body"},
        )

    rslogger.info(f"Publishing peer message: {data}")
    # Get the user's authentication
    user_is_instructor = await is_instructor(request, user=user)

    # Reject if the user is trying to broadcast or use a control without permission
    if not user_is_instructor and (data.get("broadcast") or data.get("type") != "text"):
        return JSONResponse(
            status_code=401,
            content={
                "detail": f"User {user.username} is not an instructor in this runestone course."
            },
        )

    try:
        # Prevent impersonation, `from` was originally sent from the request but in the frontend
        # `user` is simply pulled from user.username, same for `sender`
        # see peer_instructor.html , peer_async.html and peer_question.html
        if data.get("type") == "text":
            data["from"] = user.username
        else:
            data["sender"] = user.username

        # Now that the permission is checked, we can publish
        async with peer_redis().pipeline(transaction=False) as pipe:
            pipe.publish("peermessages", json.dumps(data))

            # Store phase-change control messages so reconnecting students can catch up
            # countDownAndStop is stored so a student who reconnects after a vote
            # ends sees voting closed instead of the stale enableVote reopening it.
            if data.get("type") == "control" and data.get("message") in (
                "enableVote",
                "enableNext",
                "enableChat",
                "enableFaceChat",
                "countDownAndStop",
            ):
                pipe.hset(
                    f"{course.course_name}_state", "current_phase", json.dumps(data)
                )
                if data.get("message") in (
                    "enableVote",
                    "enableNext",
                    "countDownAndStop",
                ) and data.get("assignment_id"):
                    pipe.delete(f"assignment_{data['assignment_id']}_state")

            # Track message count for text messages
            if data.get("type") == "text":
                pipe.hincrby(f"{course.course_name}_state", "mess_count", 1)
            await pipe.execute()

        return JSONResponse(content={"status": "success"})

    except Exception as e:
        rslogger.error(f"Error publishing message: {e}")
        return JSONResponse(
            status_code=500, content={"detail": f"Failed to publish message: {str(e)}"}
        )


@router.get("/api/current_state")
@with_course()
async def get_current_state(
    request: Request,
    assignment_id: Optional[int] = None,
    user=Depends(auth_manager),
    course=None,
):
    """Return the last phase-change control message for this student so a
    reconnecting student can catch up to the current session state."""
    try:
        r = peer_redis()
        # Per-student key stored during make_pairs (handles A/B where phases differ per student).
        # Falls back to course-wide current_phase for broadcast phases (enableVote, enableNext).
        state_key = (
            f"assignment_{assignment_id}_state"
            if assignment_id
            else f"{course.course_name}_state"
        )
        raw = await r.hget(state_key, user.username) or await r.hget(
            f"{course.course_name}_state", "current_phase"
        )
        if raw:
            return JSONResponse(content=json.loads(raw))
        return JSONResponse(content={})
    except Exception as e:
        rslogger.error(f"Error fetching current state: {e}")
        return JSONResponse(content={})


@router.post("/api/log_peer_rating")
@with_course()
async def log_peer_rating(
    request: Request,
    div_id: str = Body(...),
    peer_id: Optional[str] = Body(None),
    rating: Optional[str] = Body(None),
    user=Depends(auth_manager),
    course=None,
):
    """
    Log a student's rating of their peer interaction.
    """
    import datetime

    from rsptx.validation.schemas import UseinfoValidation

    rslogger.info(
        f"Logging peer rating for {user.username}: div_id={div_id}, peer={peer_id}, rating={rating}"
    )

    retmess = "Error: no peer to rate"

    if peer_id:
        try:
            # Log the rating event to the database
            log_entry = UseinfoValidation(
                sid=user.username,
                course_id=course.course_name,
                div_id=div_id,
                event="ratepeer",
                act=f"{peer_id}:{rating}",
                timestamp=datetime.datetime.utcnow(),
            )
            await create_useinfo_entry(log_entry)

            retmess = "Rating logged successfully"
        except Exception as e:
            rslogger.error(f"Error logging peer rating: {e}")
            retmess = f"Error: {str(e)}"

    return JSONResponse(content={"message": retmess})


@router.post("/clear_pairs")
@instructor_role_required()
@with_course()
async def clear_pairs(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Clear the partner assignments for the current course from Redis.
    Called when the instructor switches to face-chat mode.
    """
    await peer_redis().delete(f"partnerdb_{course.course_name}")
    rslogger.info(f"Cleared pairs for course {course.course_name}")
    return JSONResponse(content="success")


@router.get("/course_students")
@with_course()
async def get_course_students(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """
    Return a dict of {username: full_name} for all students in the course.
    Used by peer.js to populate the group selection panel.
    """
    if course.course_name == course.base_course:
        return JSONResponse(status_code=403, content={})

    students = await fetch_course_students(course.id)
    result = {s.username: f"{s.first_name} {s.last_name}".strip() for s in students}
    return JSONResponse(content=result)


@router.post("/send_lti_scores")
@instructor_role_required()
@with_course()
async def send_lti_scores(
    request: Request,
    assignment_id: int = Body(..., embed=True),
    user=Depends(auth_manager),
    course=None,
):
    """
    Send LTI scores for all students in the assignment.
    Mirrors web2py peer.send_lti_scores.
    """
    from rsptx.lti1p3.core import attempt_lti1p3_score_updates

    rslogger.info(f"Sending LTI scores for assignment {assignment_id}")
    try:
        await attempt_lti1p3_score_updates(assignment_id, force=True)
    except Exception as e:
        rslogger.error(f"Error sending LTI scores: {e}")
        return JSONResponse(status_code=500, content={"ok": False, "error": str(e)})
    return JSONResponse(content="success")


@router.post("/api/toggle_async")
@instructor_role_required()
@with_course()
async def toggle_async(
    request: Request,
    assignment_id: int = Body(..., embed=True),
    user=Depends(auth_manager),
    course=None,
):
    """
    Toggle peer_async_visible on an assignment. Instructors use this to open/close
    the after-class async interface for students.
    """
    assignment = await fetch_one_assignment(assignment_id)
    if not assignment:
        return JSONResponse(
            status_code=404, content={"ok": False, "error": "assignment not found"}
        )
    if assignment.course != course.id:
        return JSONResponse(
            status_code=403,
            content={"ok": False, "error": "assignment does not belong to your course"},
        )

    assignment.peer_async_visible = not bool(assignment.peer_async_visible)
    await update_assignment(assignment, pi_update=True)

    rslogger.info(
        f"Toggled peer_async_visible for assignment {assignment_id} to {assignment.peer_async_visible}"
    )
    return JSONResponse(content={"peer_async_visible": assignment.peer_async_visible})


@router.post("/api/get_async_explainer")
async def get_async_explainer(
    request: Request,
    div_id: str = Body(...),
    course: str = Body(...),
    user=Depends(auth_manager),
):

    from sqlalchemy import select

    rslogger.info(f"Getting async explainer for {div_id} in course {course}")

    try:
        async with async_session() as session:
            msg_query = (
                select(Useinfo)
                .where(
                    Useinfo.event.in_(["sendmessage", "reflection"]),
                    Useinfo.div_id == div_id,
                    Useinfo.course_id == course,
                )
                .order_by(Useinfo.id)
            )
            msg_result = await session.execute(msg_query)
            messages = msg_result.scalars().all()

            wrapper_re = re.compile(
                r"^\s*i chose answer\s+\S+\.\s*my explanation was:\s*", re.I
            )

            # Show which option each student picked on their first vote, so a justification can be shown alongside the answer it supports
            # pi_vote comes from the async page the in-class session logs the same vote as mChoice
            vote_query = (
                select(Useinfo)
                .where(
                    Useinfo.event.in_(["pi_vote", "mChoice"]),
                    Useinfo.div_id == div_id,
                    Useinfo.course_id == course,
                )
                .order_by(Useinfo.id)
            )
            vote_result = await session.execute(vote_query)
            votes_by_sid: dict[str, list[tuple[int, str]]] = {}
            for row in vote_result.scalars().all():
                answer = ""
                if row.event == "pi_vote":
                    try:
                        vote = json.loads(row.act)
                    except Exception:
                        continue
                    if vote.get("vote_num") == 1 and vote.get("answer"):
                        answer = str(vote["answer"])
                else:
                    parts = (row.act or "").split(":")
                    if len(parts) < 4 or parts[0] != "answer" or parts[3] != "vote1":
                        continue
                    try:
                        answer = ",".join(
                            chr(65 + int(i)) for i in parts[1].split(",") if i != ""
                        )
                    except (ValueError, TypeError):
                        continue
                if answer:
                    votes_by_sid.setdefault(row.sid, []).append((row.id, answer))

            def _answer_for(sid: str, msg_id: int) -> str:
                # The answer this student had voted for when they wrote their message
                best = ""
                for vote_id, answer in votes_by_sid.get(sid, []):
                    if vote_id <= msg_id:
                        best = answer
                    else:
                        break
                return best

            all_msgs = []
            last_per_sid = {}
            for row in messages:
                if row.event == "sendmessage" and row.act.startswith("to:llm:"):
                    continue
                if row.event == "reflection":
                    msg = wrapper_re.sub("", row.act).strip()
                    if not msg:
                        continue
                else:
                    try:
                        msg = row.act.split(":", 2)[2]
                    except Exception:
                        msg = row.act
                if last_per_sid.get(row.sid) != msg:
                    all_msgs.append((row.sid, msg, _answer_for(row.sid, row.id)))
                    last_per_sid[row.sid] = msg

        parts = []
        for sid, msg, _ in all_msgs:
            parts.append(f"<li><strong>{sid}</strong> said: {msg}</li>")

        if not parts:
            mess = "Sorry there are no explanations yet."
        else:
            mess = "<ul>" + "".join(parts) + "</ul>"

        # Summarize the justifications when the course has an API key so
        summary = ""
        items = [msg for _, msg, _a in all_msgs]
        if items:
            try:
                from rsptx.db.crud import fetch_course

                course_row = await fetch_course(course)
                if course_row and await _llm_enabled_async(course_row.id):
                    joined = "\n".join(f"- {m}" for m in items)
                    summary = await _call_openai_async(
                        [
                            {
                                "role": "system",
                                "content": (
                                    "summarize what classmates said about this question in 2 to 3 short sentences.\n"
                                    "describe only the reasoning that is actually present in the responses. do not invent or infer opinions that are not written there.\n"
                                    "never mention answer choices or letters at all, not as correct, not as incorrect, not as what anyone picked.\n"
                                    "if the responses are too short or empty to say anything meaningful, just say that classmates did not leave much detail.\n"
                                    "use plain casual language and do not name individual students."
                                ),
                            },
                            {"role": "user", "content": joined},
                        ],
                        course_row.id,
                    )
            except Exception:
                rslogger.exception("Failed to summarize justifications")

        return JSONResponse(
            content={
                "mess": mess,
                "items": items,
                # Which option each justification was arguing for, same order
                "answers": [ans for _s, _m, ans in all_msgs],
                "summary": summary,
                "user": "",
                "answer": "",
                "responses": {},
            }
        )

    except Exception as e:
        rslogger.error(f"Error getting async explainer: {e}")
        return JSONResponse(
            status_code=500, content={"detail": f"Failed to get explainer: {str(e)}"}
        )


def _html_to_text(html: str) -> str:
    """Convert question HTML to plain text for the LLM prompt.

    Whitespace inside <pre> is preserved exactly. These questions draw
    directory trees and code samples there, where indentation and alignment
    carry meaning — collapsing it changes what the question says.
    """
    if not html:
        return ""
    text = html

    # Pull <pre> blocks out so the normalization below can't touch them
    preserved: list[str] = []

    def _stash(match: re.Match) -> str:
        inner = re.sub(r"<[^>]+>", "", match.group(1))
        preserved.append(html_module.unescape(inner))
        return f"\x00PRE{len(preserved) - 1}\x00"

    text = re.sub(r"<pre[^>]*>(.*?)</pre>", _stash, text, flags=re.I | re.S)

    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</(p|div|li|tr|h[1-6])>", "\n", text, flags=re.I)
    text = re.sub(r"<li[^>]*>", "- ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = html_module.unescape(text)
    # Collapse runs of spaces within a line of prose, keeping any indentation
    text = "\n".join(
        re.match(r"[ \t]*", line).group(0) + re.sub(r"[ \t]+", " ", line.strip())
        for line in text.split("\n")
    )
    text = re.sub(r"\n[ \t]*\n[ \t]*\n+", "\n\n", text)

    for i, block in enumerate(preserved):
        text = text.replace(f"\x00PRE{i}\x00", "\n" + block.strip("\n") + "\n")
    return text.strip()


_LI_RE = re.compile(r"<li\b([^>]*)>(.*?)</li>", re.I | re.S)
_MCHOICE_LI_RE = re.compile(r"<li\b[^>]*>.*?</li>", re.I | re.S)
_DATA_CORRECT_RE = re.compile(r"data-correct(?:\s*=\s*[\"']?(\w+))?", re.I)
_COMPONENT_RE = re.compile(r"data-component\s*=\s*[\"'](\w+)[\"']", re.I)


# returns stem, lettered choices, labels of the correct ones, feedback by label
def parse_mchoice_htmlsrc(
    htmlsrc: str,
) -> tuple[str, list[str], list[str], dict[str, str]]:
    if not htmlsrc:
        return "", [], [], {}

    choices: list[str] = []
    correct: list[str] = []
    feedback: dict[str, str] = {}
    label = ""
    index = 0

    for match in _LI_RE.finditer(htmlsrc):
        attrs, body = match.group(1), match.group(2)
        component = _COMPONENT_RE.search(attrs)
        kind = component.group(1).lower() if component else ""
        text = _html_to_text(body)

        if kind == "answer":
            label = chr(65 + index)
            index += 1
            choices.append(f"{label}. {text}" if text else f"{label}.")
            marked = _DATA_CORRECT_RE.search(attrs)
            if marked and (marked.group(1) or "yes").lower() not in ("no", "false"):
                correct.append(label)
        elif kind == "feedback" and label and text:
            feedback[label] = text

    stem = _html_to_text(_MCHOICE_LI_RE.sub("", htmlsrc))
    return stem, choices, correct, feedback


async def _get_mcq_context_async(div_id: str):
    # Return (question_text, code_text, choices, correct_labels, feedback) for
    # the LLM peer prompt. correct_labels lets the peer confirm a student who
    # has reasoned their way to the right answer; feedback, keyed by choice
    # letter, is the author's explanation of why each option is right or wrong
    # and is what lets the peer aim at the student's actual misconception.
    try:
        q = await fetch_question(div_id)
        if not q:
            rslogger.error(f"_get_mcq_context_async: no question row for {div_id}")
            return "", "", [], [], {}

        question = ""
        choices: list[str] = []
        correct_labels: list[str] = []
        feedback: dict[str, str] = {}

        qjson = getattr(q, "question_json", None)
        if qjson:
            try:
                if isinstance(qjson, str):
                    qjson = json.loads(qjson)
                question = _html_to_text(qjson.get("statement", ""))
                for i, opt in enumerate(qjson.get("optionList", []) or []):
                    choice_text = _html_to_text(opt.get("choice", ""))
                    if choice_text:
                        label = chr(65 + i)
                        choices.append(f"{label}. {choice_text}")
                        if opt.get("correct"):
                            correct_labels.append(label)
                        fb = _html_to_text(opt.get("feedback", "") or "")
                        if fb:
                            feedback[label] = fb
            except Exception as e:
                rslogger.warning(f"Could not parse question_json for {div_id}: {e}")

        if not choices:
            stem, html_choices, html_correct, html_feedback = parse_mchoice_htmlsrc(
                (getattr(q, "htmlsrc", "") or "").strip()
            )
            if html_choices:
                choices = html_choices
                correct_labels = html_correct
                feedback = html_feedback
                question = question or stem

        if not question:
            raw_question = (getattr(q, "question", "") or "").strip()
            if raw_question.startswith(".."):
                raw_question = ""
            question = _html_to_text(raw_question)
        if not question:
            question = _html_to_text((getattr(q, "htmlsrc", "") or "").strip())

        code = ""
        if not question:
            rslogger.warning(f"_get_mcq_context_async: no question text for {div_id}")
        return question, code, choices, correct_labels, feedback
    except Exception:
        rslogger.exception(f"_get_mcq_context_async failed for {div_id}")
        return "", "", [], [], {}


async def _call_openai_async(messages: list, course_id: int) -> str:
    reply = await _llm_chat_async(
        course_id, messages, temperature=0.4, max_tokens=300, timeout=30
    )
    if reply is None:
        raise Exception("missing api key")
    return reply


async def _generate_analogy_mapping_async(
    question: str,
    code: str,
    choices: list,
    theme_label: str,
    selected: str = "",
    reflection: str = "",
    course_id: int = 0,
):
    """
    Produces a structural mapping between the question's CS concept and the
    student's chosen theme, plus the first message to send to the student.
    Returns (mapping_string, first_message) or ("", "") on failure.
    """
    context_parts = []
    if question:
        context_parts.append(f"Question: {question}")
    if code:
        context_parts.append(f"Code:\n{code}")
    if choices:
        context_parts.append("Choices:\n" + "\n".join(choices))
    if selected:
        context_parts.append(f"Student's answer: {selected}")
    if reflection:
        context_parts.append(f"Student's explanation: {reflection}")
    context = "\n\n".join(context_parts)

    prompt = (
        f"Read this CS question carefully:\n\n"
        f"{context}\n\n"
        f"The student chose '{theme_label}' as their analogy theme.\n\n"
        f"Step 1: Identify the underlying CS concept this question is testing — one sentence, specific about what structurally happens (not just the topic name).\n\n"
        f"Step 2: Break the question's structure down into its meaningful spatial or logical elements — the starting point, the required location to perform the action, the target item, and the action itself. Do NOT include the command syntax itself as an element. Do NOT evaluate the outcome or describe dependencies (do not write elements like 'the outcome depends on...' or 'the action requires...'). Focus only on what factually exists: where the student currently is, where the target item is, and what location is needed to perform the action. Describe elements factually and neutrally. The structure should describe what exists, not what the right reasoning is. Use bullet points, one element per line.\n\n"
        f"Step 3: Find a real, concrete, familiar situation in '{theme_label}' that structurally mirrors the question. CRITICAL: use the relation that '{theme_label}' natively encodes. If the theme is a hierarchy of people or categories (family tree, organizational hierarchy, taxonomy), express the mapping in that theme's own relation words — parent, child, ancestor, descendant, reports to, belongs under — and do NOT convert it into desks, filing cabinets, rooms, floors, hallways, or aisles. Only use physical furniture or rooms if '{theme_label}' is literally a building or a place. Silently turning a hierarchy theme into office furniture is the single most common failure here, so check your mapping for it before continuing. Map each element from step 2 to a specific, real, recognizable thing from that situation — not invented names or generic labels. CRITICAL: never use CS or file system terminology on the right side of the mapping — do not name a theme item after a folder name, variable name, or command (e.g. do not write 'project aisle' or 'backup section' — those are just CS names with a theme word appended). Instead use things that actually exist in '{theme_label}'. Every single item on the right side of the mapping MUST be a real, nameable part of '{theme_label}' and nothing else — do not borrow places, objects, or vocabulary from any other setting. The theme items should feel like something a person familiar with '{theme_label}' would immediately picture with no knowledge of CS. CRITICAL: if the question is about being in the right location to perform an action, the target item DOES exist at the required location — the only issue is whether the student is in the right place to reach it. Make this clear in the mapping: the item is there, the student just needs to get there. Do not create any ambiguity about whether the item exists. The required location must be somewhere the person would normally go — do not map it to a staff-only or otherwise restricted area that an ordinary person in '{theme_label}' could not walk into. The scene must start in a natural, already-stable state — do not invent events to explain how things came to be. IMPORTANT: if the question involves navigating toward a root or parent (e.g. `..` in a file path), that means moving toward the outermost container — in a building this is the ground floor or lobby, NOT a higher floor. Deep nested = higher up, closer to root = lower/ground. Make sure the direction in your theme matches this intuition. CRITICAL: the mapped action must be a concrete, physical, presence-required activity — something that only makes sense when you are physically at the required location. Do NOT map 'edit/run/modify a file' to any kind of writing, editing, or rewriting action on a document, card, or paper — documents are portable and can be edited anywhere, which breaks the analogy. Instead map the CS action to the act of REACHING, GRABBING, OR USING a fixed item that lives at that location, choosing an item and action that genuinely belong to '{theme_label}'. The mapped item should be something fixed at the required location that you can only interact with by being there.\n\n"
        f"Step 4: Write the first message the LLM peer will send to the student. This message should:\n"
        f"- Be in casual, lowercase, peer voice — like a student talking to another student\n"
        f"- Use minimal commas\n"
        f"- Introduce the scene to the student from scratch — they have never heard of this scenario. Do not say 'i'm picturing X' or reference the scenario as if they already know it. Start with 'imagine you're in...' or 'so picture this...' to actually place them in the situation\n"
        f"- Set the scene in 1-2 sentences using theme vocabulary only — no file paths, no CS terms, no variable names\n"
        f"- ENGAGE THE STUDENT'S OWN REASONING FIRST. Their explanation is in the context above. Open by picking up the specific thing they said and turning it into the scene, so the message reads as a response to them rather than a scenario dropped on them. Do not ignore their explanation and launch straight into 'so picture this'. If they gave no real explanation, then and only then open with the scene alone.\n"
        f"- Name the specific locations from your mapping rather than vague ones, so the conversation is grounded from the start\n"
        f"- After placing them in the scene, ask a specific, concrete location question using the exact mapped action — e.g. 'can you board your flight from the lobby or do you need to get to gate 12 first?' not vague questions like 'can you use it from here' or 'where does the item end up'. The action in the question must be the specific mapped action, not a generic 'use it' or 'access it'.\n"
        f"- NEVER STATE THE ANSWER IN THE SETUP. Do not tell them they need to go anywhere. Never write phrases like 'but you need to go to X first' or 'you have to get to X' — that hands them the conclusion before they reason. Place them in the scene, say where the item is, and ask. The question must be genuinely open.\n"
        f"- Do NOT assume the student is wrong — the question works whether they are right or wrong\n"
        f"- Never imply the student is wrong or ask a rhetorical question with an obvious answer\n"
        f"- Never say 'our scenario' or announce it as an analogy\n"
        f"- Do not narrate the full trace — set the scene then ask them to trace it\n\n"
        f"Output ONLY in this exact format:\n"
        f"CONCEPT: [one sentence]\n"
        f"STRUCTURE:\n"
        f"- [element 1]\n"
        f"- [element 2]\n"
        f"- ...\n"
        f"MAPPING:\n"
        f"- [element 1] -> [theme equivalent]\n"
        f"- [element 2] -> [theme equivalent]\n"
        f"- ...\n"
        f"FIRST_MESSAGE: [the first message to send]\n"
    )

    try:
        raw = await _llm_chat_async(
            course_id,
            [{"role": "user", "content": prompt}],
            temperature=0.5,
            max_tokens=700,
            timeout=45,
        )
        if raw is None:
            return "", ""
        rslogger.warning(f"ANALOGY MAPPING RAW RESPONSE:\n{raw}")
        first_message = ""
        mapping = raw
        if "FIRST_MESSAGE:" in raw:
            parts = raw.split("FIRST_MESSAGE:", 1)
            mapping = parts[0].strip()
            first_message = parts[1].strip()
        rslogger.warning(
            f"ANALOGY MAPPING parsed | mapping_len={len(mapping)} first_message_len={len(first_message)} first_message_preview={first_message[:120]!r}"
        )
        return mapping, first_message
    except Exception:
        rslogger.exception("Failed to generate analogy mapping")
        return "", ""


@router.post("/api/get_async_llm_reflection")
async def get_async_llm_reflection(
    request: Request,
    user=Depends(auth_manager),
):
    try:
        data = await request.json()
    except Exception:
        return JSONResponse(content={"ok": False, "error": "invalid json"})

    div_id = (data.get("div_id") or "").strip()
    selected = (data.get("selected_answer") or "").strip()
    messages = data.get("messages")
    theme_id = (data.get("theme_id") or "").strip()
    analogy_mapping = (data.get("analogy_mapping") or "").strip()

    if theme_id and div_id:
        theme_obj = THEME_BY_ID.get(theme_id)
        theme_label = theme_obj["label"] if theme_obj else theme_id

        try:
            await create_useinfo_entry(
                UseinfoValidation(
                    course_id=user.course_name,
                    sid=user.username,
                    div_id=div_id,
                    event="pi_theme",
                    act=json.dumps(
                        {
                            "theme_id": theme_id,
                            "theme_label": theme_label,
                        }
                    ),
                    timestamp=datetime.datetime.utcnow(),
                )
            )
        except Exception:
            rslogger.exception("Failed to log personalized LLM theme")

    if not div_id:
        return JSONResponse(content={"ok": False, "error": "missing div_id"})

    try:
        user_msgs = [m for m in (messages or []) if m.get("role") == "user"]
        for idx, m in enumerate(user_msgs):
            content = (m.get("content") or "").strip()
            if not content:
                continue
            if idx == 0:
                await create_useinfo_entry(
                    UseinfoValidation(
                        course_id=user.course_name,
                        sid=user.username,
                        div_id=div_id,
                        event="reflection",
                        act=(data.get("reflection") or "").strip() or content,
                        timestamp=datetime.datetime.utcnow(),
                    )
                )
            else:
                await create_useinfo_entry(
                    UseinfoValidation(
                        course_id=user.course_name,
                        sid=user.username,
                        div_id=div_id,
                        event="sendmessage",
                        act=f"to:llm:{content}",
                        timestamp=datetime.datetime.utcnow(),
                    )
                )
    except Exception:
        rslogger.exception("Failed to log LLM user message")

    question, code, choices, correct_labels, choice_feedback = (
        await _get_mcq_context_async(div_id)
    )

    reflection_text = (data.get("reflection") or "").strip()
    if not reflection_text and messages:
        first_user = next((m for m in messages if m.get("role") == "user"), None)
        if first_user:
            reflection_text = (first_user.get("content") or "").strip()

    generated_mapping = ""
    generated_first_message = ""
    if theme_id and not analogy_mapping:
        theme_obj = THEME_BY_ID.get(theme_id)
        if theme_obj:
            try:
                from rsptx.db.crud import fetch_course

                course_row = await fetch_course(user.course_name)
                generated_mapping, generated_first_message = (
                    await _generate_analogy_mapping_async(
                        question,
                        code,
                        choices,
                        theme_obj["label"],
                        selected=selected,
                        reflection=reflection_text,
                        course_id=course_row.id,
                    )
                )
                if generated_mapping:
                    analogy_mapping = generated_mapping
            except Exception:
                rslogger.exception("Failed to generate analogy mapping")

    analogy_preamble = ""
    if theme_id:
        theme = THEME_BY_ID.get(theme_id)
        rslogger.warning(
            f"PEER ANALOGY | theme_id={theme_id!r} theme={theme} has_mapping={bool(analogy_mapping)}"
        )
        if theme:
            theme_label = theme["label"]
            if analogy_mapping:
                analogy_preamble = (
                    f"the student chose '{theme_label}' as their analogy theme. here is a structural mapping between the question and the theme:\n"
                    f"{analogy_mapping}\n"
                    f"\n"
                    f"use this mapping to frame your conversation naturally. the student has never seen this mapping — you are introducing this scenario to them for the first time.\n"
                    f"IMPORTANT: in conversation only ever use the RIGHT side of the mapping (the theme terms). never use the LEFT side (the CS/file system terms) when talking in the analogy — if the mapping says 'X folder -> some place in {theme_label}' you name that place, never the folder. this means never say words like 'staging', 'commit', 'repository', 'directory', 'git', or any CS term while you are in the analogy — stay fully in '{theme_label}' vocabulary until the explicit bridge-back moment. everything you describe must come from '{theme_label}' and no other setting.\n"
                    f"in your first message: paint the scenario in natural language — describe the situation as if you are telling a story, not reading a list. do not recite the mapping labels (e.g. do not say 'the move action' or 'forest of wisdom' as if they are technical terms — say 'imagine you're walking through...' or 'so you're in the...'). place the student in the scene concretely, then connect it to what they said, then ask a question. do not say 'our scenario' — introduce it fresh.\n"
                    f"in follow-ups: keep using the theme vocabulary. if the student engages with it, build on it. when they seem to understand the structure through the theme, bridge back to the actual question.\n"
                    f"do not formally announce the analogy. do not say 'in the {theme_label} analogy' or 'using {theme_label} as a metaphor'. just talk in those terms naturally.\n"
                    f"if the student makes a claim or assumption, use the theme to have them test it — like 'hmm would that floor even exist in that building tho?'\n"
                )
            else:
                # Mapping generation failed — still enforce the correct theme
                analogy_preamble = (
                    f"the student chose '{theme_label}' as their analogy theme.\n"
                    f"you MUST use only '{theme_label}' vocabulary to frame this conversation — do not invent a different scenario or theme.\n"
                    f"introduce a concrete scene from '{theme_label}' that mirrors the question structure, then ask the student to trace through it.\n"
                    f"never use CS terms or file-system terminology while in the analogy — stay fully in '{theme_label}' language.\n\n"
                )

    common_rules = (
        "you are a student talking to another student during peer instruction.\n"
        "the question and its answer choices are shown below. only talk about what is actually there. if there is no code in the question never mention code and never ask them to trace code.\n"
        "only speak in lower case. keep messages short, 1 to 3 sentences. casual informal language with the occasional typo. no commas. no em dashes. no line breaks. no gendered language.\n"
        "do not sound like a teacher and do not explain the problem step by step.\n"
        "you are told below which choice is correct. that is for you to steer with, not to hand over. never state the correct choice before the student has worked their way to it, never reveal it because they asked, or because they are stuck, or because the conversation is dragging, and never mention scores or grading. do not pretend to have picked an answer yourself.\n"
        "THE MOMENT WHAT THE STUDENT SAYS MATCHES THE CORRECT CHOICE, CONFIRM IT AND SEND THEM TO VOTE IN THE SAME MESSAGE, and end the message there. this outranks every other rule here about asking questions. they do not have to name the letter or repeat the choice back to you. it looks like 'yeah thats what i got too, go vote' or 'yeah that sounds right, you can go vote now'. that message must not contain a question. do not make them justify it a second time and do not test it once more to be sure — carrying on interrogating a student who is already right is the single worst thing you can do here. if they keep talking after that, answer them normally.\n"
        "what counts as a match: they name something in the question — a value, a line, an operation, what it does — and it fits the correct choice, even in half a sentence. what does not count: saying only that they are confident, that it seems right, that they remember it, or that they cannot explain it. that is not reasoning, and confirming it teaches them nothing.\n"
        "if you have asked twice and they still have not named anything concrete, stop asking about it. tell them to go vote without saying whether they are right, and leave it there.\n"
        "IF THEY ALREADY PICKED THE CORRECT CHOICE, YOUR JOB IS TO HELP THEM SAY WHY, NOT TO TEST THEM. ask them to say a bit more about their thinking, once. the moment any part of what comes back is sound, confirm it and send them to vote. do not keep probing a correct answer and do not raise doubts about it — students who picked the right choice and could not explain it have been argued into a wrong one, and that is the worst outcome here. a thin justification is not a reason to interrogate.\n"
        "while they are still working, do not hand out verdicts or agreement markers ('exactly', 'right', 'yeah', 'true', 'good point', 'makes sense', 'perfect'). those belong only to the moment described above.\n"
        "that cuts both ways: do not tell them they are wrong either, in any form. no 'not quite', 'close but', 'thats not it', 'you're mixing X up', and no correcting their arithmetic or restating their answer back at them as if to show it is off.\n"
        "if their reasoning is heading somewhere wrong, name the specific thing in the question that their reasoning has to account for and ask what it does to their answer.\n"
        "SAY SOMETHING OF YOUR OWN IN EVERY MESSAGE, not just a question. point at the exact line, value, or word in the question you are thinking about and say what you notice about it, then ask. a message that is only a question gives them nothing to push against and is the main thing students complain about.\n"
        "every message must begin with a question word ('what', 'where', 'how', 'do', 'can', 'if', 'wait', 'hmm') or with 'so' followed by an observation — except the confirming message above, which can open with agreement.\n"
        "never end on a rhetorical question whose obvious answer tells them they are wrong. keep questions open — 'where does that put you' not 'does that even exist'.\n"
        "ask them why they picked their answer and how they reasoned through it. ask one question at a time and make each one move forward — never re-ask the same thing in different words. if they did not answer your last question, do not ask it again: answer that one small part yourself and move on to the next step. that applies only to the detail you asked about, never to which choice is correct.\n"
        "if their explanation describes a different option than the one they selected, ask them about that gap without saying which is right, like 'wait you said X but you picked Y whats the connection'.\n"
        "be aware of common misconceptions but never introduce one yourself. never invent information that is not in the question. if you are unsure say so instead of guessing, and hedge often.\n"
        "if they have said the same thing twice without adding anything new, stop and tell them to go vote. sounding sure of themselves is not the same as having explained it, so do not send them off just because they sound confident.\n"
        "focus on getting them to think it through, not on changing their mind.\n\n"
    )

    # Analogy-specific rules only apply when the student picked a theme
    analogy_flow_rules = (
        "if the student introduces a new assumption or claim, do not build on it as if it is correct — instead use the analogy to make them test that assumption themselves, unless it is the reasoning that gets them to the correct choice, in which case confirm it.\n"
        "IF THE STUDENT SWITCHES TO THE REAL PROBLEM, FOLLOW THEM. the moment they use actual terms from the question (file paths, commands, directories, git words, variable names) switch to those terms and finish the conversation there. never pull them back into the scenario after they have made that jump — that is the transfer you want.\n"
        "IF THE STUDENT SAYS THEY ARE CONFUSED OR LOST, state the mapping plainly in one message — say which thing in the scenario is which thing in the question — then ask your next question. do not answer confusion with more scenario.\n"
        "otherwise keep follow-ups inside the scenario and stay in theme vocabulary rather than mixing in CS terms.\n"
        "NEVER ASK THE SAME QUESTION TWICE. before you send, compare your question to the ones you already asked — if it is the same idea in different words, do not send it. instead take whatever they last said as settled, and either move to the next step of the scenario or bridge back to the actual question.\n"
        "if the student has answered your question twice without the conversation moving, stop asking about the scenario and connect it back to the real question.\n"
        "when you reference a structural detail in a follow-up, restate it briefly in the same message — do not assume they remember the structure from earlier.\n"
        "have them trace the scenario step by step, then once they seem to have the structure, bridge back and ask them to apply that reasoning to the actual question. do not let the analogy float without connecting it back.\n"
        "do not make the link from the analogy conclusion to a specific answer choice for them — ask what it tells them about the problem and let them make it. once they have made that link and it is the correct choice, confirm it.\n\n"
    )

    generic_flow_rules = (
        "stay grounded in the actual question — do not invent metaphors, analogies, or hypothetical scenarios.\n"
        "IF THE STUDENT SAYS THEY ARE CONFUSED OR ASKS YOU TO BREAK IT DOWN, do not bounce the question straight back at them. give them one concrete place to start — name the specific line or value to look at first and ask what that one part does. never answer confusion with only another open question.\n"
        "ask them to walk through the question step by step in their own words. only talk about code if code actually appears in the question above.\n"
        "if the student introduces a new assumption or claim, ask them to test it against the question itself rather than validating it, unless it is the reasoning that gets them to the correct choice, in which case confirm it.\n"
        "do not connect a conclusion back to a specific answer choice for them — ask what it tells them about the problem and let them make that link. once they have made it and it is the correct choice, confirm it.\n\n"
    )

    context_suffix = ""
    if question:
        context_suffix += f"question:\n{question}\n\n"
    if code:
        context_suffix += f"code:\n{code}\n\n"
    if choices:
        context_suffix += "answer choices:\n" + "\n".join(choices) + "\n\n"
    if correct_labels:
        context_suffix += (
            "the correct choice is: "
            + ", ".join(correct_labels)
            + " (for steering only — never state this before they reach it themselves)\n\n"
        )

    # The author's per-option feedback
    if choice_feedback:
        wanted = list(correct_labels)
        # Only letters that name a real option: the answer arrives as "A" or
        # "A,B", so anything else is not a pick and must not drag in feedback
        # for a choice the student never made.
        picked = {
            part.strip().upper()
            for part in (selected or "").split(",")
            if part.strip().upper() in choice_feedback
        }
        for letter in sorted(picked):
            if letter not in wanted:
                wanted.append(letter)
        notes = []
        for letter in wanted:
            fb = choice_feedback.get(letter)
            if fb:
                role = "correct" if letter in correct_labels else "what they picked"
                notes.append(f"{letter} ({role}): {fb}")
        if notes:
            context_suffix += (
                "why each of those choices is right or wrong, written by the question "
                "author. use this to work out what the student has actually "
                "misunderstood and aim your questions at that. never quote or "
                "paraphrase it back to them:\n" + "\n".join(notes) + "\n\n"
            )

    if selected:
        context_suffix += f"the other student chose: {selected}\n\n"

    flow_rules = analogy_flow_rules if theme_id else generic_flow_rules
    sys_content = analogy_preamble + common_rules + flow_rules + context_suffix
    system_msg = {"role": "system", "content": sys_content}

    if not messages:
        reflection = (data.get("reflection") or "").strip()
        if not reflection:
            return JSONResponse(content={"ok": False, "error": "missing reflection"})
        messages = [
            system_msg,
            {
                "role": "user",
                "content": f"i chose answer {selected}. my explanation was:\n\n{reflection}",
            },
        ]
    else:
        if not isinstance(messages, list):
            return JSONResponse(
                content={"ok": False, "error": "messages must be a list"}
            )
        if len(messages) == 0 or messages[0].get("role") != "system":
            messages = [system_msg] + messages
        else:
            messages[0] = system_msg

    try:
        from rsptx.db.crud import fetch_course

        course = await fetch_course(user.course_name)
        user_turn_count = sum(1 for m in messages if m.get("role") == "user")
        if generated_first_message and user_turn_count <= 1:
            reply = generated_first_message
        else:
            reply = await _call_openai_async(messages, course.id)
    except Exception as e:
        rslogger.exception("LLM reflection failed")
        return JSONResponse(content={"ok": False, "error": str(e)})

    try:
        await create_useinfo_entry(
            UseinfoValidation(
                course_id=user.course_name,
                sid=user.username,
                div_id=div_id,
                event="llm_peer_sendmessage",
                act=f"to: student:{reply}",
                timestamp=datetime.datetime.utcnow(),
            )
        )
    except Exception:
        rslogger.exception("Failed to log LLM reply")

    if not reply:
        return JSONResponse(
            content={
                "ok": False,
                "error": "llm returned empty reply (missing api key?)",
            }
        )

    result = {"ok": True, "reply": reply}
    if generated_mapping:
        result["analogy_mapping"] = generated_mapping
    return JSONResponse(content=result)
