"""
Functional tests for instructor routes in the assignment server.

Routes decorated with @instructor_role_required() call auth_manager() directly
inside the decorator — not via FastAPI's Depends() — so they are tested via
the ``auth_instructor_client`` fixture, which patches auth_manager at the
endpoint_validators module level and uses a real instructor DB user.

Tests are async functions sharing the session event loop with the asyncpg
connection pool.
"""

import pytest
from fastapi.responses import HTMLResponse
from types import SimpleNamespace

pytestmark = pytest.mark.asyncio(loop_scope="session")


async def test_gradebook_public_url_uses_react_shell(
    auth_instructor_client, monkeypatch
):
    """The established public URL is served by the React shell."""
    called = {}

    async def fake_get_builder(request, path, user, response_class):
        called["path"] = path
        return HTMLResponse('<div id="root"></div>')

    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.get_builder",
        fake_get_builder,
    )

    response = await auth_instructor_client.get("/instructor/gradebook")

    assert response.status_code == 200
    assert '<div id="root"></div>' in response.text
    assert called["path"] == "/gradebook"


async def test_temporary_react_gradebook_preview_url_is_removed(
    auth_instructor_client,
):
    """The temporary review alias must not remain as a second public page."""
    response = await auth_instructor_client.get("/instructor/react/gradebook")

    assert response.status_code == 404


@pytest.mark.parametrize(
    "path",
    [
        "/instructor/grader",
        "/instructor/grader/13/questions/24",
    ],
)
async def test_delegated_grader_can_open_grader_react_shell(
    auth_delegated_grader_client,
    monkeypatch,
    path,
):
    """Delegated graders can enter both the grader root and deep links."""

    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.get_webpack_static_imports",
        lambda _course: {"css": [], "js": []},
    )
    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.get_react_imports",
        lambda _reactdir: {"css": [], "js": []},
    )

    response = await auth_delegated_grader_client.get(path)

    assert response.status_code == 200
    assert '<div id="root"></div>' in response.text
    assert "eBookConfig.isInstructor = false;" in response.text


async def test_student_cannot_open_grader_react_shell(auth_student_client):
    response = await auth_student_client.get("/instructor/grader")

    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/"


async def test_delegated_grader_cannot_open_builder_react_shell(
    auth_delegated_grader_client,
):
    response = await auth_delegated_grader_client.get(
        "/instructor/builder?allow_delegated_grader=true"
    )

    assert response.status_code in (302, 307)
    assert response.headers["location"] == "/"


# ---------------------------------------------------------------------------
# GET /instructor/assignments
# ---------------------------------------------------------------------------


async def test_get_assignments(auth_instructor_client):
    """Instructor can list assignments for their course."""
    resp = await auth_instructor_client.get("/instructor/assignments")
    assert resp.status_code == 200
    data = resp.json()
    assert "detail" in data
    assert "assignments" in data["detail"]


# ---------------------------------------------------------------------------
# POST /instructor/assignments
# ---------------------------------------------------------------------------


async def test_create_assignment(auth_instructor_client):
    """Instructor can create a new assignment."""
    payload = {
        "name": "route_test_assignment",
        "description": "Created by route test",
        "duedate": "2099-01-01T00:00:00",
        "points": 10,
        "kind": "Regular",
        "visible": True,
        "peer_async_visible": False,
    }
    resp = await auth_instructor_client.post("/instructor/assignments", json=payload)
    assert resp.status_code == 201
    data = resp.json()
    assert data["detail"]["status"] == "success"
    assert "id" in data["detail"]

    get_resp = await auth_instructor_client.get(
        f"/instructor/assignments/{data['detail']['id']}"
    )
    assert get_resp.status_code == 200
    assert get_resp.json()["detail"]["assignment"]["blind_grading"] is False


async def test_update_assignment_blind_grading(auth_instructor_client):
    """Instructor can opt one assignment into delegated anonymous grading."""
    create_resp = await auth_instructor_client.post(
        "/instructor/assignments",
        json={
            "name": "route_test_assignment_blind_grading",
            "description": "Blind grading policy route test",
            "duedate": "2099-01-01T00:00:00",
            "points": 10,
            "kind": "Regular",
            "visible": True,
            "peer_async_visible": False,
        },
    )
    assert create_resp.status_code == 201
    assignment_id = create_resp.json()["detail"]["id"]

    get_resp = await auth_instructor_client.get(
        f"/instructor/assignments/{assignment_id}"
    )
    assignment = get_resp.json()["detail"]["assignment"]
    assignment["blind_grading"] = True

    update_resp = await auth_instructor_client.put(
        f"/instructor/assignments/{assignment_id}", json=assignment
    )
    assert update_resp.status_code == 200

    updated_resp = await auth_instructor_client.get(
        f"/instructor/assignments/{assignment_id}"
    )
    assert updated_resp.status_code == 200
    assert updated_resp.json()["detail"]["assignment"]["blind_grading"] is True

    assignment["blind_grading"] = False
    disable_resp = await auth_instructor_client.put(
        f"/instructor/assignments/{assignment_id}", json=assignment
    )
    assert disable_resp.status_code == 200

    disabled_resp = await auth_instructor_client.get(
        f"/instructor/assignments/{assignment_id}"
    )
    assert disabled_resp.status_code == 200
    assert disabled_resp.json()["detail"]["assignment"]["blind_grading"] is False


# ---------------------------------------------------------------------------
# GET /instructor/assignments/{id}
# ---------------------------------------------------------------------------


async def test_get_assignment_by_id(auth_instructor_client):
    """Instructor can fetch a specific assignment by id after creating one."""
    payload = {
        "name": "route_test_assignment_for_get",
        "description": "For GET by id test",
        "duedate": "2099-01-01T00:00:00",
        "points": 5,
        "kind": "Regular",
        "visible": True,
        "peer_async_visible": False,
    }
    create_resp = await auth_instructor_client.post(
        "/instructor/assignments", json=payload
    )
    assert create_resp.status_code == 201
    assignment_id = create_resp.json()["detail"]["id"]

    get_resp = await auth_instructor_client.get(
        f"/instructor/assignments/{assignment_id}"
    )
    assert get_resp.status_code == 200
    data = get_resp.json()
    assert "assignment" in data["detail"]
    assert data["detail"]["assignment"]["id"] == assignment_id


# ---------------------------------------------------------------------------
# GET /instructor/course_roster
# ---------------------------------------------------------------------------


async def test_course_roster(auth_instructor_client):
    """Instructor can retrieve the course roster with a students list."""
    resp = await auth_instructor_client.get("/instructor/course_roster")
    assert resp.status_code == 200
    data = resp.json()
    assert "students" in data["detail"]
    assert isinstance(data["detail"]["students"], list)


async def test_course_roster_rejects_non_instructor(auth_student_client):
    """A non-instructor (student) is rejected by @instructor_role_required()."""
    resp = await auth_student_client.get("/instructor/course_roster")
    assert resp.status_code in (401, 403)


async def test_instructor_manages_delegated_graders(
    auth_instructor_client, student_user
):
    """An instructor can grant, list, and revoke a course grader."""

    from rsptx.db.crud import (
        create_user_course_entry,
        delete_user_course_entry,
        fetch_course,
    )

    course = await fetch_course("test_course_1")
    user_id = student_user.id
    await create_user_course_entry(user_id, course.id)
    await auth_instructor_client.delete(f"/instructor/delegated_graders/{user_id}")

    try:
        before = await auth_instructor_client.get("/instructor/delegated_graders")
        assert before.status_code == 200
        assert user_id in {
            candidate["id"]
            for candidate in before.json()["detail"]["eligible_students"]
        }

        granted = await auth_instructor_client.post(
            "/instructor/delegated_graders", json={"user_id": user_id}
        )
        assert granted.status_code == 200

        after = await auth_instructor_client.get("/instructor/delegated_graders")
        assert user_id in {grader["id"] for grader in after.json()["detail"]["graders"]}

        revoked = await auth_instructor_client.delete(
            f"/instructor/delegated_graders/{user_id}"
        )
        assert revoked.status_code == 200
        assert revoked.json()["detail"]["removed"] is True
    finally:
        await auth_instructor_client.delete(f"/instructor/delegated_graders/{user_id}")
        await delete_user_course_entry(user_id, course.id)


async def test_delegated_grader_list_includes_existing_membership(
    auth_instructor_client, delegated_grader_user
):
    response = await auth_instructor_client.get("/instructor/delegated_graders")

    assert response.status_code == 200
    assert delegated_grader_user.id in {
        grader["id"] for grader in response.json()["detail"]["graders"]
    }


async def test_delegated_grader_management_rejects_unknown_user(
    auth_instructor_client,
):
    missing = await auth_instructor_client.post(
        "/instructor/delegated_graders", json={"user_id": 999_999_999}
    )
    assert missing.status_code == 404


async def test_delegated_grader_management_rejects_student(auth_student_client):
    denied = await auth_student_client.get("/instructor/delegated_graders")
    assert denied.status_code in (401, 403)


# ---------------------------------------------------------------------------
# Instructor course switcher
# ---------------------------------------------------------------------------


async def test_recent_instructor_courses_marks_current_course(auth_instructor_client):
    response = await auth_instructor_client.get("/instructor/courses/recent")

    assert response.status_code == 200
    courses = response.json()["detail"]["courses"]
    assert any(
        course["course_name"] == "test_course_1" and course["is_current"]
        for course in courses
    )


async def test_switch_instructor_course_updates_active_course(
    auth_instructor_client, monkeypatch
):
    updated = {}
    recorded = {}

    async def fake_fetch_course(course_name):
        return SimpleNamespace(id=22, course_name=course_name)

    async def fake_instructor_courses(user_id, course_id):
        return [SimpleNamespace(instructor=user_id, course=course_id)]

    async def fake_update_user(user_id, values):
        updated.update(user_id=user_id, values=values)

    async def fake_record_access(username, course_name, timestamp):
        recorded.update(username=username, course_name=course_name, timestamp=timestamp)

    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.fetch_course",
        fake_fetch_course,
    )
    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.fetch_instructor_courses",
        fake_instructor_courses,
    )
    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.update_user",
        fake_update_user,
    )
    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.record_course_access",
        fake_record_access,
    )

    response = await auth_instructor_client.post(
        "/instructor/courses/switch", json={"course_name": "test_course_2"}
    )

    assert response.status_code == 200
    assert response.json()["detail"] == {
        "status": "success",
        "course_name": "test_course_2",
    }
    assert updated["values"] == {"course_name": "test_course_2", "course_id": 22}
    assert recorded["course_name"] == "test_course_2"


async def test_switch_instructor_course_rejects_course_not_taught(
    auth_instructor_client, monkeypatch
):
    async def fake_fetch_course(course_name):
        return SimpleNamespace(id=22, course_name=course_name)

    async def fake_instructor_courses(user_id, course_id):
        return []

    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.fetch_course",
        fake_fetch_course,
    )
    monkeypatch.setattr(
        "rsptx.assignment_server_api.routers.instructor.fetch_instructor_courses",
        fake_instructor_courses,
    )

    response = await auth_instructor_client.post(
        "/instructor/courses/switch", json={"course_name": "not_my_course"}
    )

    assert response.status_code == 403


# ---------------------------------------------------------------------------
# GET /instructor/assignments/{id}/late_students
# ---------------------------------------------------------------------------

import csv  # noqa: E402
import datetime  # noqa: E402
import io  # noqa: E402
import json  # noqa: E402

from rsptx.db.crud import (  # noqa: E402
    create_assignment,
    create_assignment_question,
    create_question,
    create_useinfo_entry,
    create_deadline_exception,
    fetch_all_deadline_exceptions,
    fetch_assigned_question_ids,
    fetch_assignment_questions,
    fetch_course,
    fetch_question,
    retire_question_by_name,
)
from rsptx.db.models import (  # noqa: E402
    AssignmentQuestionValidator,
    AssignmentValidator,
    QuestionValidator,
    UseinfoValidation,
)
from rsptx.response_helpers.core import canonical_utcnow  # noqa: E402

LATE_COURSE = "test_course_1"
# Enforced assignments use a due date in the past so we can record submissions
# on either side of it.
LATE_DUEDATE = datetime.datetime(2020, 1, 1)
BEFORE_DUE = datetime.datetime(2019, 6, 1)
AFTER_DUE = datetime.datetime(2020, 6, 1)


async def _add_question(name, qnumber=None):
    return await create_question(
        QuestionValidator(
            base_course=LATE_COURSE,
            name=name,
            qnumber=qnumber,
            chapter="ch1",
            subchapter="sub1",
            author="test_instructor",
            question="late route test question?",
            timestamp=canonical_utcnow(),
            question_type="mchoice",
            is_private=False,
            from_source=False,
            review_flag=False,
        )
    )


async def _add_assignment(course_id, name, enforce_due):
    assignment = await create_assignment(
        AssignmentValidator(
            course=course_id,
            name=name,
            points=10,
            released=False,
            description="late route test assignment",
            duedate=LATE_DUEDATE,
            visible=True,
            from_source=False,
            is_peer=False,
            current_index=0,
            peer_async_visible=False,
            enforce_due=enforce_due,
        )
    )
    return assignment


async def _link_question(assignment_id, question_id):
    await create_assignment_question(
        AssignmentQuestionValidator(
            assignment_id=assignment_id,
            question_id=question_id,
            points=10,
            activities_required=0,
            reading_assignment=False,
            sorting_priority=0,
            which_to_grade="best_answer",
            autograde="pct_correct",
        )
    )


async def _add_useinfo(sid, div_id, timestamp):
    await create_useinfo_entry(
        UseinfoValidation(
            timestamp=timestamp,
            sid=sid,
            event="mChoice",
            act="answer:1",
            div_id=div_id,
            course_id=LATE_COURSE,
        )
    )


@pytest.fixture(scope="session")
async def late_work_assignment(instructor_user):
    """An enforced assignment with one late and one on-time submission."""
    course = await fetch_course(LATE_COURSE)
    q = await _add_question("late_route_q1")
    assignment = await _add_assignment(course.id, "late_route_assignment", True)
    await _link_question(assignment.id, q.id)
    # testuser1 submitted after the deadline -> late.
    await _add_useinfo("testuser1", "late_route_q1", AFTER_DUE)
    # ontime_student submitted before the deadline -> not late.
    await _add_useinfo("ontime_student", "late_route_q1", BEFORE_DUE)
    return assignment


@pytest.fixture(scope="session")
async def non_enforced_assignment(instructor_user):
    """An assignment that does not enforce its due date, with a late submission."""
    course = await fetch_course(LATE_COURSE)
    q = await _add_question("late_route_q2")
    assignment = await _add_assignment(course.id, "non_enforced_assignment", False)
    await _link_question(assignment.id, q.id)
    await _add_useinfo("testuser1", "late_route_q2", AFTER_DUE)
    return assignment


@pytest.fixture(scope="session")
async def other_course_assignment(instructor_user):
    """An enforced assignment that lives in a different course (PTXSB)."""
    course = await fetch_course("PTXSB")
    assignment = await _add_assignment(course.id, "other_course_late_assignment", True)
    return assignment


async def test_late_students_lists_late_student(
    auth_instructor_client, late_work_assignment
):
    """Only the student who submitted after the deadline is reported."""
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{late_work_assignment.id}/late_students"
    )
    assert resp.status_code == 200
    detail = resp.json()["detail"]
    assert detail["assignment_id"] == late_work_assignment.id
    assert detail["enforce_due"] is True
    assert detail["due_date"] == LATE_DUEDATE.isoformat()
    assert detail["course_timezone"]

    usernames = [s["username"] for s in detail["students"]]
    assert "testuser1" in usernames
    assert "ontime_student" not in usernames

    late = next(s for s in detail["students"] if s["username"] == "testuser1")
    assert late["name"]  # a display name is always provided
    assert late["extension_days"] == 0
    assert late["effective_due_date"] == LATE_DUEDATE.isoformat()
    assert late["first_late_activity_at"] == AFTER_DUE.isoformat()


async def test_late_students_not_enforced_is_empty(
    auth_instructor_client, non_enforced_assignment
):
    """When the due date is not enforced no work is counted as late."""
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{non_enforced_assignment.id}/late_students"
    )
    assert resp.status_code == 200
    detail = resp.json()["detail"]
    assert detail["enforce_due"] is False
    assert detail["students"] == []


async def test_late_students_other_course_forbidden(
    auth_instructor_client, other_course_assignment
):
    """An instructor cannot read late work for an assignment in another course."""
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{other_course_assignment.id}/late_students"
    )
    assert resp.status_code == 404


async def test_late_students_rejects_non_instructor(
    auth_student_client, late_work_assignment
):
    """A non-instructor (student) is rejected by @instructor_role_required()."""
    resp = await auth_student_client.get(
        f"/instructor/assignments/{late_work_assignment.id}/late_students"
    )
    assert resp.status_code in (401, 403)


# ---------------------------------------------------------------------------
# GET /instructor/assignments/{id}/student_scores
# ---------------------------------------------------------------------------


@pytest.fixture(scope="session")
async def scored_student(instructor_user):
    """A student actually enrolled in the instructor's course."""
    from rsptx.db.crud import create_user, create_user_course_entry, fetch_user
    from rsptx.db.models import AuthUserValidator

    course = await fetch_course(LATE_COURSE)
    existing = await fetch_user("scored_student")
    if existing:
        return existing

    user = await create_user(
        AuthUserValidator(
            username="scored_student",
            first_name="Scored",
            last_name="Student",
            password="xxx",
            email="scored_student@example.com",
            course_name=LATE_COURSE,
            course_id=course.id,
            donated=True,
            active=True,
            accept_tcp=True,
            created_on=datetime.datetime(2020, 1, 1),
            modified_on=datetime.datetime(2020, 1, 1),
            registration_key="",
            registration_id="",
            reset_password_key="",
        )
    )
    await create_user_course_entry(user.id, course.id)
    return user


@pytest.fixture(scope="session")
async def scored_assignment(scored_student):
    """An assignment with two questions, only one of which the student has a
    score for."""
    from rsptx.db.crud import create_question_grade_entry

    course = await fetch_course(LATE_COURSE)
    assignment = await _add_assignment(course.id, "scored_route_assignment", True)
    q1 = await _add_question("scored_route_q1", qnumber="Q3.4.1")
    # No qnumber: the popup falls back to the question name for this one.
    q2 = await _add_question("scored_route_q2")
    await _link_question(assignment.id, q1.id)
    await _link_question(assignment.id, q2.id)
    await create_question_grade_entry(
        "scored_student", LATE_COURSE, "scored_route_q1", 7
    )
    # The question ids ride along; the popup posts them to /grader/regrade.
    return assignment, {"scored_route_q1": q1.id, "scored_route_q2": q2.id}


async def test_student_scores_lists_every_question(
    auth_instructor_client, scored_assignment
):
    """Every question is listed, scored or not, with the score when there is one."""
    assignment, question_ids = scored_assignment
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{assignment.id}/student_scores",
        params={"username": "scored_student"},
    )
    assert resp.status_code == 200
    detail = resp.json()["detail"]
    assert detail["assignment_id"] == assignment.id
    assert detail["username"] == "scored_student"
    assert detail["student_name"]

    by_name = {q["name"]: q for q in detail["questions"]}
    assert by_name["scored_route_q1"]["score"] == 7
    assert by_name["scored_route_q1"]["points"] == 10
    # The popup labels questions by qnumber when there is one.
    assert by_name["scored_route_q1"]["qnumber"] == "Q3.4.1"
    # The ids are what the popup's regrade button posts to /grader/regrade.
    assert by_name["scored_route_q1"]["id"] == question_ids["scored_route_q1"]
    assert by_name["scored_route_q2"]["id"] == question_ids["scored_route_q2"]
    # Unanswered questions still show up, with no score.
    assert by_name["scored_route_q2"]["score"] is None
    assert by_name["scored_route_q2"]["qnumber"] is None
    # The popup uses this to explain a stored total that disagrees with the
    # question scores; there is no Grade row here, so it is the default.
    assert detail["manual_total"] is False
    assert detail["total_score"] is None


async def test_student_scores_unknown_student_404(
    auth_instructor_client, scored_assignment
):
    """A student who is not in the instructor's course is not reported on."""
    assignment, _ = scored_assignment
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{assignment.id}/student_scores",
        params={"username": "no_such_student_at_all"},
    )
    assert resp.status_code == 404


async def test_student_scores_other_course_forbidden(
    auth_instructor_client, other_course_assignment
):
    """An instructor cannot read scores for an assignment in another course."""
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{other_course_assignment.id}/student_scores",
        params={"username": "scored_student"},
    )
    assert resp.status_code == 404


async def test_student_scores_rejects_non_instructor(
    auth_student_client, scored_assignment
):
    """A non-instructor (student) is rejected by @instructor_role_required()."""
    assignment, _ = scored_assignment
    resp = await auth_student_client.get(
        f"/instructor/assignments/{assignment.id}/student_scores",
        params={"username": "scored_student"},
    )
    assert resp.status_code in (401, 403)


# ---------------------------------------------------------------------------
# Cross-course assignment sharing and import
# ---------------------------------------------------------------------------


async def _add_shareable_assignment(course_id, name, is_private):
    return await create_assignment(
        AssignmentValidator(
            course=course_id,
            name=name,
            points=10,
            released=False,
            description="sharing route test assignment",
            duedate=datetime.datetime(2099, 1, 1),
            visible=True,
            from_source=False,
            is_peer=False,
            current_index=0,
            peer_async_visible=False,
            kind="Regular",
            is_private=is_private,
        )
    )


@pytest.fixture(scope="session")
async def foreign_course(instructor_user):
    """A course the caller does not instruct, derived from a book.

    Deliberately not a base course: assignments that live directly on a book
    row have always been copyable by anyone, so one of those would pass the
    authorization check for a reason unrelated to the sharing flag.
    """
    from rsptx.db.crud import create_course, create_course_attribute
    from rsptx.db.models import CoursesValidator

    existing = await fetch_course("route_foreign_course")
    if existing:
        return existing

    await create_course(
        CoursesValidator(
            course_name="route_foreign_course",
            base_course="PTXSB",
            term_start_date=datetime.date(2026, 1, 1),
            login_required=False,
            allow_pairs=False,
            downloads_enabled=False,
            courselevel="",
            institution="Other University",
            new_server=True,
        )
    )
    course = await fetch_course("route_foreign_course")
    await create_course_attribute(course.id, "share_assignments", "true")
    return course


@pytest.fixture(scope="session")
async def foreign_shared_assignment(foreign_course):
    """A shareable assignment in a course the caller does not instruct."""
    return await _add_shareable_assignment(foreign_course.id, "route_shared_hw", False)


@pytest.fixture(scope="session")
async def closed_foreign_course(instructor_user):
    """A foreign course that never opted in to sharing."""
    from rsptx.db.crud import create_course
    from rsptx.db.models import CoursesValidator

    existing = await fetch_course("route_closed_course")
    if existing:
        return existing

    await create_course(
        CoursesValidator(
            course_name="route_closed_course",
            base_course="PTXSB",
            term_start_date=datetime.date(2026, 1, 1),
            login_required=False,
            allow_pairs=False,
            downloads_enabled=False,
            courselevel="",
            institution="Other University",
            new_server=True,
        )
    )
    return await fetch_course("route_closed_course")


@pytest.fixture(scope="session")
async def foreign_private_assignment(closed_foreign_course):
    """An assignment in a course that has not opted in to sharing.

    Its own course rather than the shared one: opting in covers every assignment
    in a course, so a single course cannot hold both cases.
    """
    return await _add_shareable_assignment(
        closed_foreign_course.id, "route_private_hw", True
    )


@pytest.fixture(scope="session")
async def base_course_private_assignment(instructor_user):
    """A private assignment sitting directly on a book row."""
    course = await fetch_course("PTXSB")
    return await _add_shareable_assignment(course.id, "route_book_private_hw", True)


async def test_search_lists_a_shared_foreign_assignment(
    auth_instructor_client, foreign_shared_assignment
):
    resp = await auth_instructor_client.post(
        "/instructor/assignments/search", json={"page": 0, "limit": 50}
    )
    assert resp.status_code == 200
    names = [a["name"] for a in resp.json()["detail"]["assignments"]]
    assert "route_shared_hw" in names


async def test_search_omits_a_course_that_has_not_opted_in(
    auth_instructor_client, foreign_private_assignment
):
    """Sharing is off until a course turns it on."""
    resp = await auth_instructor_client.post(
        "/instructor/assignments/search", json={"page": 0, "limit": 50}
    )
    assert resp.status_code == 200
    names = [a["name"] for a in resp.json()["detail"]["assignments"]]
    assert "route_private_hw" not in names


async def test_search_can_be_limited_to_the_callers_own_courses(
    auth_instructor_client, foreign_shared_assignment
):
    """test_instructor teaches only the course being imported into.

    Search already leaves that one out, so narrowing to their own courses has
    to leave nothing -- and in particular must not fall back to showing
    everything, which is how an empty "my courses" list could go wrong.
    """
    wide = await auth_instructor_client.post(
        "/instructor/assignments/search", json={"page": 0, "limit": 50}
    )
    assert "route_shared_hw" in [
        a["name"] for a in wide.json()["detail"]["assignments"]
    ]

    narrowed = await auth_instructor_client.post(
        "/instructor/assignments/search",
        json={"page": 0, "limit": 50, "only_my_courses": True},
    )
    assert narrowed.status_code == 200
    assert narrowed.json()["detail"]["assignments"] == []


async def test_search_marks_an_assignment_the_caller_already_imported(
    auth_instructor_client, foreign_course
):
    """Its own assignment, not the shared fixture, so test order cannot decide
    whether the "before" case has already been imported."""
    assignment = await _add_shareable_assignment(
        foreign_course.id, "route_reimport_hw", False
    )

    async def search_row():
        resp = await auth_instructor_client.post(
            "/instructor/assignments/search",
            json={
                "page": 0,
                "limit": 50,
                "filters": {
                    "name": {"value": "route_reimport_hw", "matchMode": "equals"}
                },
            },
        )
        assert resp.status_code == 200
        return resp.json()["detail"]["assignments"][0]

    assert (await search_row())["already_imported"] is False

    imported = await auth_instructor_client.post(
        f"/instructor/assignments/{assignment.id}/import"
    )
    assert imported.status_code == 201

    row = await search_row()
    assert row["already_imported"] is True
    assert row["imported_as"] == imported.json()["detail"]["name"]


async def test_search_lists_a_books_own_assignment(
    auth_instructor_client, base_course_private_assignment
):
    """Official material needs no sharing flag, and says so in the row."""
    resp = await auth_instructor_client.post(
        "/instructor/assignments/search",
        json={
            "page": 0,
            "limit": 50,
            "filters": {
                "name": {"value": "route_book_private_hw", "matchMode": "equals"}
            },
        },
    )
    assert resp.status_code == 200
    rows = resp.json()["detail"]["assignments"]
    assert [r["name"] for r in rows] == ["route_book_private_hw"]
    assert rows[0]["is_official"] is True


async def test_shareable_courses_lists_a_course_with_shared_assignments(
    auth_instructor_client, foreign_shared_assignment
):
    resp = await auth_instructor_client.get("/instructor/shareable_courses")
    assert resp.status_code == 200
    detail = resp.json()["detail"]
    names = [c["course_name"] for c in detail["courses"]]
    assert "route_foreign_course" in names
    assert detail["pagination"]["total"] >= 1


async def test_shareable_tree_nests_assignments_under_their_course(
    auth_instructor_client, foreign_shared_assignment
):
    """Exercises the real route, not just the query behind it.

    Regression: this lived at /assignments/shareable_tree, which Starlette
    matched against the much earlier /assignments/{assignment_id} and rejected
    in int coercion. A CRUD-only test cannot see that.
    """
    resp = await auth_instructor_client.get("/instructor/shareable_tree")
    assert resp.status_code == 200, resp.text

    courses = resp.json()["detail"]["courses"]
    source = next(c for c in courses if c["course_name"] == "route_foreign_course")
    assert "route_shared_hw" in [a["name"] for a in source["assignments"]]


async def test_shareable_tree_can_be_limited_to_this_book(
    auth_instructor_client, foreign_shared_assignment
):
    """The caller's book is test_course_1; the shared course is on PTXSB."""
    resp = await auth_instructor_client.get(
        "/instructor/shareable_tree", params={"use_base_course": True}
    )
    assert resp.status_code == 200
    names = [c["course_name"] for c in resp.json()["detail"]["courses"]]
    assert "route_foreign_course" not in names

    wide = await auth_instructor_client.get("/instructor/shareable_tree")
    assert "route_foreign_course" in [
        c["course_name"] for c in wide.json()["detail"]["courses"]
    ]


async def test_import_course_takes_a_whole_courses_assignments(
    auth_instructor_client, foreign_course
):
    """Bulk import, with its own course so the counts do not depend on which
    other tests have already copied from the shared fixture."""
    from rsptx.db.crud import fetch_course

    source = await fetch_course("route_foreign_course")
    await _add_shareable_assignment(source.id, "route_bulk_one", False)

    resp = await auth_instructor_client.post(
        "/instructor/assignments/import_course",
        json={"source_course_id": source.id},
    )
    assert resp.status_code == 201, resp.text
    detail = resp.json()["detail"]
    assert "route_bulk_one" in detail["imported"]
    assert detail["failed"] == []

    # A second pass finds nothing new.
    again = await auth_instructor_client.post(
        "/instructor/assignments/import_course",
        json={"source_course_id": source.id},
    )
    assert again.status_code == 201
    assert again.json()["detail"]["imported"] == []
    assert "route_bulk_one" in again.json()["detail"]["skipped_existing"]


async def test_import_course_refuses_the_callers_own_course(
    auth_instructor_client, instructor_user
):
    course = await fetch_course(instructor_user.course_name)
    resp = await auth_instructor_client.post(
        "/instructor/assignments/import_course",
        json={"source_course_id": course.id},
    )
    assert resp.status_code == 400


async def test_preview_of_a_shared_assignment_is_allowed(
    auth_instructor_client, foreign_shared_assignment
):
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{foreign_shared_assignment.id}/preview"
    )
    assert resp.status_code == 200
    assert resp.json()["detail"]["name"] == "route_shared_hw"


async def test_preview_of_a_private_foreign_assignment_is_refused(
    auth_instructor_client, foreign_private_assignment
):
    resp = await auth_instructor_client.get(
        f"/instructor/assignments/{foreign_private_assignment.id}/preview"
    )
    assert resp.status_code == 404


async def test_import_of_a_shared_assignment_succeeds(
    auth_instructor_client, foreign_shared_assignment
):
    resp = await auth_instructor_client.post(
        f"/instructor/assignments/{foreign_shared_assignment.id}/import"
    )
    assert resp.status_code == 201
    detail = resp.json()["detail"]
    assert detail["status"] == "success"
    # The client tells the instructor what was left behind, so the count is
    # part of the response even when nothing was.
    assert detail["skipped_readings"] == 0
    assert detail["retired_exercises"] == 0


async def test_import_of_a_private_foreign_assignment_is_refused(
    auth_instructor_client, foreign_private_assignment
):
    resp = await auth_instructor_client.post(
        f"/instructor/assignments/{foreign_private_assignment.id}/import"
    )
    assert resp.status_code == 404


async def test_duplicate_refuses_an_assignment_from_another_course(
    auth_instructor_client, foreign_private_assignment
):
    """Duplicate is a within-course operation.

    Without this check it would copy any assignment by id, which is a way
    around the sharing rules the import endpoint enforces -- and the import
    browser now puts foreign ids in front of the caller.
    """
    resp = await auth_instructor_client.post(
        f"/instructor/assignments/{foreign_private_assignment.id}/duplicate"
    )
    assert resp.status_code == 404


async def test_delete_refuses_an_assignment_from_another_course(
    auth_instructor_client, foreign_shared_assignment
):
    """Deleting keys off the id alone, so it has to be scoped to the course."""
    resp = await auth_instructor_client.delete(
        f"/instructor/assignments/{foreign_shared_assignment.id}"
    )
    assert resp.status_code == 404

    # Still there.
    still_there = await auth_instructor_client.get(
        f"/instructor/assignments/{foreign_shared_assignment.id}/preview"
    )
    assert still_there.status_code == 200


async def test_a_private_assignment_on_a_book_is_still_importable(
    auth_instructor_client, base_course_private_assignment
):
    """Assignments that live directly on a book row stay copyable by anyone.

    That is what the older Copy Assignments page has always allowed, so the
    sharing flag does not take it away. Search agrees: a book's assignments are
    listed without anyone opting in, since no book author has a UI for the flag
    and requiring one would hide every official assignment there is.
    """
    resp = await auth_instructor_client.post(
        f"/instructor/assignments/{base_course_private_assignment.id}/import"
    )
    assert resp.status_code == 201


# ---------------------------------------------------------------------------
# GET /instructor/download_assignment/{id}
# ---------------------------------------------------------------------------

# useinfo timestamps are naive UTC (canonical_utcnow), and the RS_info cookie's
# ``tz_offset`` is UTC minus local time in hours, the way bookfuncs.js sends it
# (Date.getTimezoneOffset() / 60: +5 for US Eastern, -5.5 for India). So the
# instructor's local time is the stored timestamp minus the offset.
DOWNLOAD_UTC_TS = datetime.datetime(2026, 3, 10, 2, 0, 0)


@pytest.fixture(scope="session")
async def download_assignment(instructor_user):
    """An assignment with a single submission logged at a known UTC time."""
    course = await fetch_course(LATE_COURSE)
    q = await _add_question("download_route_q1")
    assignment = await _add_assignment(course.id, "download_route_assignment", False)
    await _link_question(assignment.id, q.id)
    await _add_useinfo("download_student", "download_route_q1", DOWNLOAD_UTC_TS)
    return assignment


async def _download_rows(client, assignment_id, rs_info=None):
    headers = {"Cookie": f"RS_info={rs_info}"} if rs_info is not None else {}
    resp = await client.get(
        f"/instructor/download_assignment/{assignment_id}", headers=headers
    )
    assert resp.status_code == 200
    rows = list(csv.DictReader(io.StringIO(resp.text)))
    return [r for r in rows if r["SID"] == "download_student"]


@pytest.mark.parametrize(
    "tz_offset,expected_local",
    [
        # US Eastern, UTC-5: 02:00 UTC is 21:00 the previous day.
        (5.0, "2026-03-09 21:00:00"),
        # India, UTC+5:30: 02:00 UTC is 07:30 the same day. Half-hour zones only
        # come out right if the offset keeps its fractional part.
        (-5.5, "2026-03-10 07:30:00"),
        # UTC instructor: unchanged.
        (0, "2026-03-10 02:00:00"),
    ],
)
async def test_download_assignment_reports_the_instructors_local_time(
    auth_instructor_client, download_assignment, tz_offset, expected_local
):
    """The CSV shows local time, matching what the analytics reports show.

    Reported by instructors as downloaded logfiles disagreeing with the
    on-screen reports for the same submissions.
    """
    rows = await _download_rows(
        auth_instructor_client,
        download_assignment.id,
        json.dumps({"tz_offset": tz_offset, "timezone": "test"}),
    )
    assert len(rows) == 1
    assert rows[0]["Timestamp"] == expected_local


async def test_download_assignment_without_an_rs_info_cookie(
    auth_instructor_client, download_assignment
):
    """An instructor who never loaded a book page has no RS_info cookie.

    The offset is then unknown, so the stored UTC timestamp is reported as-is
    rather than the request failing.
    """
    rows = await _download_rows(auth_instructor_client, download_assignment.id)
    assert len(rows) == 1
    assert rows[0]["Timestamp"] == "2026-03-10 02:00:00"


# ---------------------------------------------------------------------------
# POST /instructor/fetch_chooser_data
# ---------------------------------------------------------------------------

CHOOSER_CHAPTER = "chooser_ch"


def _chooser_question(name, qnumber=None, **kw):
    from rsptx.db.models import Question

    fields = dict(
        base_course=LATE_COURSE,
        name=name,
        qnumber=qnumber,
        chapter=CHOOSER_CHAPTER,
        subchapter="chooser_sub",
        author="test_instructor",
        question="the question source, which the chooser never sends",
        htmlsrc=f"<div id='{name}'></div>",
        timestamp=canonical_utcnow(),
        question_type="mchoice",
        is_private=False,
        from_source=True,
        review_flag=False,
    )
    fields.update(kw)
    return Question(**fields)


@pytest.fixture(scope="session")
async def chooser_book(instructor_user):
    """One chapter with one subchapter of questions in the instructor's book."""
    from rsptx.db.async_session import async_session
    from rsptx.db.models import Chapter, SubChapter

    async with async_session.begin() as session:
        chapter = Chapter(
            chapter_name="Chooser Chapter",
            course_id=LATE_COURSE,
            chapter_label=CHOOSER_CHAPTER,
            chapter_num=90,
        )
        session.add(chapter)
        await session.flush()
        session.add(
            SubChapter(
                sub_chapter_name="Chooser Section",
                chapter_id=chapter.id,
                sub_chapter_label="chooser_sub",
                skipreading=False,
                sub_chapter_num=3,
            )
        )
        page = _chooser_question("chooser_page", question_type="page")
        session.add_all(
            [
                # Q1.10 before Q1.2 in SQL's plain string order; the tree must
                # put them in natural order.
                _chooser_question("chooser_q10", "Q1.10"),
                _chooser_question("chooser_q2", "Q1.2"),
                _chooser_question("chooser_opt", "Q1.3", optional=True),
                _chooser_question(
                    "chooser_mine", "Q1.4", is_private=True, owner="test_instructor"
                ),
                _chooser_question(
                    "chooser_theirs", "Q1.5", is_private=True, owner="someone_else"
                ),
                page,
            ]
        )
    return page.id


async def test_chooser_data_builds_the_chapter_tree(
    auth_instructor_client, chooser_book
):
    """The tree nests questions under chapter and subchapter, in natural order,
    with the section's page id and its count of required questions."""
    resp = await auth_instructor_client.post(
        "/instructor/fetch_chooser_data",
        json={"skipreading": False, "from_source_only": True, "pages_only": False},
    )
    assert resp.status_code == 200
    tree = resp.json()["detail"]["questions"]
    chapter = next(c for c in tree if c["key"] == CHOOSER_CHAPTER)
    assert chapter["data"] == {
        "title": "Chooser Chapter",
        "num": 90,
        "chapter_num": 90,
    }
    [section] = chapter["children"]
    assert section["key"] == "chooser_sub"
    assert section["data"] == {
        "title": "Chooser Section",
        "num": 3,
        "chapter_num": 90,
        "sub_chapter_num": 3,
        "chapter": CHOOSER_CHAPTER,
        "subchapter": "chooser_sub",
        "id": chooser_book,
        # The page and every question but the optional one; someone else's
        # private question is not listed at all.
        "numQuestions": 4,
    }
    assert [q["key"] for q in section["children"]] == [
        "chooser_page",
        "chooser_q2",
        "chooser_opt",
        "chooser_mine",
        "chooser_q10",
    ]
    data = section["children"][1]["data"]
    assert data["name"] == "chooser_q2"
    assert data["htmlsrc"] == "<div id='chooser_q2'></div>"
    assert data["chapter_num"] == 90 and data["sub_chapter_num"] == 3
    assert data["optional"] is None and data["from_source"] is True
    assert "question" not in data and "timestamp" not in data


# ---------------------------------------------------------------------------
# Adding a retired exercise to an assignment
# ---------------------------------------------------------------------------


@pytest.fixture(scope="session")
async def exercise_target(non_enforced_assignment):
    """An assignment in the instructor's course for these tests to add to.

    Borrowed, not created. test_assignment_sharing.py looks for its rows among
    every assignment the whole suite has made, 100 to a page, so each new
    assignment here pushes the ones it wants towards a page it never reads.
    """
    return non_enforced_assignment


async def test_new_assignment_q_attaches_a_live_question(
    auth_instructor_client, exercise_target
):
    question = await _add_question("new_aq_live_q")
    assignment = exercise_target

    resp = await auth_instructor_client.post(
        "/instructor/new_assignment_q",
        json={"assignment_id": assignment.id, "question_id": question.id, "points": 1},
    )

    assert resp.status_code == 201
    assert question.id in await fetch_assigned_question_ids([question.id])


async def test_new_assignment_q_refuses_a_retired_question(
    auth_instructor_client, exercise_target
):
    """Search hides a retired exercise; posting its id directly must not get
    round that. Nothing is attached."""
    question = await _add_question("new_aq_retired_q")
    assignment = exercise_target
    await retire_question_by_name(question.name, LATE_COURSE, "test_editor")

    resp = await auth_instructor_client.post(
        "/instructor/new_assignment_q",
        json={"assignment_id": assignment.id, "question_id": question.id, "points": 1},
    )

    assert resp.status_code == 409
    assert resp.json()["detail"].startswith("This exercise has been retired")
    assert question.id not in await fetch_assigned_question_ids([question.id])


async def test_assignment_exercises_adds_live_questions(
    auth_instructor_client, exercise_target
):
    """The assignment builder adds exercises through this route."""
    question = await _add_question("put_exercises_live_q")
    assignment = exercise_target

    resp = await auth_instructor_client.put(
        "/instructor/assignment_exercises",
        json={
            "isReading": False,
            "assignmentId": assignment.id,
            "idsToAdd": [question.id],
        },
    )

    assert resp.status_code == 200
    assert question.id in await fetch_assigned_question_ids([question.id])


async def test_assignment_exercises_refuses_a_batch_with_a_retired_question(
    auth_instructor_client, exercise_target
):
    """One retired exercise refuses the whole batch: the live one picked
    alongside it is not added either, and the message says so."""
    live = await _add_question("put_exercises_batch_live_q")
    retired = await _add_question("put_exercises_batch_retired_q")
    assignment = exercise_target
    await retire_question_by_name(retired.name, LATE_COURSE, "test_editor")

    resp = await auth_instructor_client.put(
        "/instructor/assignment_exercises",
        json={
            "isReading": False,
            "assignmentId": assignment.id,
            "idsToAdd": [live.id, retired.id],
        },
    )

    assert resp.status_code == 409
    detail = resp.json()["detail"]
    assert detail.startswith("1 of these exercises has been retired")
    assert "nothing was added" in detail
    assert await fetch_assigned_question_ids([live.id, retired.id]) == set()


async def test_assignment_exercises_can_remove_a_retired_question(
    auth_instructor_client, exercise_target
):
    """An instructor can always take a retired exercise out of an assignment."""
    question = await _add_question("put_exercises_remove_retired_q")
    assignment = exercise_target
    link = await create_assignment_question(
        AssignmentQuestionValidator(
            assignment_id=assignment.id,
            question_id=question.id,
            points=10,
            activities_required=0,
            reading_assignment=False,
            sorting_priority=0,
            which_to_grade="best_answer",
            autograde="pct_correct",
        )
    )
    await retire_question_by_name(question.name, LATE_COURSE, "test_editor")

    resp = await auth_instructor_client.put(
        "/instructor/assignment_exercises",
        json={
            "isReading": False,
            "assignmentId": assignment.id,
            "idsToRemove": [link.id],
        },
    )

    assert resp.status_code == 200
    assert question.id not in await fetch_assigned_question_ids([question.id])


# ---------------------------------------------------------------------------
# Changing an assignment in another course
# ---------------------------------------------------------------------------


async def _make_row(assignment_id, question_id, priority=7):
    return await create_assignment_question(
        AssignmentQuestionValidator(
            assignment_id=assignment_id,
            question_id=question_id,
            points=10,
            activities_required=0,
            reading_assignment=False,
            sorting_priority=priority,
            which_to_grade="best_answer",
            autograde="pct_correct",
        )
    )


async def _rows(assignment_id):
    """The assignment's rows as they are in the database, keyed by id."""
    return {
        r.AssignmentQuestion.id: (
            r.AssignmentQuestion.question_id,
            r.AssignmentQuestion.points,
            r.AssignmentQuestion.sorting_priority,
        )
        for r in await fetch_assignment_questions(assignment_id)
    }


@pytest.fixture(scope="session")
async def foreign_row(foreign_private_assignment):
    """A question in an assignment of a course the caller does not teach."""
    question = await _add_question("foreign_row_q")
    return await _make_row(foreign_private_assignment.id, question.id)


@pytest.fixture(scope="session")
async def own_row(exercise_target):
    """A question in an assignment of the caller's own course."""
    question = await _add_question("own_row_q")
    return await _make_row(exercise_target.id, question.id)


def _row_payload(row, **changes):
    return {**row.model_dump(), "points": 99, **changes}


def _new_question_payload(name, assignment_id):
    return {
        "name": name,
        "source": "src",
        "question_type": "mchoice",
        "htmlsrc": "<p>q</p>",
        "question_json": "{}",
        "chapter": "ch1",
        "subchapter": "sub1",
        "points": 1,
        "is_reading": False,
        "assignment_id": assignment_id,
    }


@pytest.mark.parametrize(
    "method, path, build",
    [
        pytest.param(
            "PUT",
            "assignment_question",
            lambda own, foreign: _row_payload(foreign),
            id="update-row",
        ),
        pytest.param(
            "PUT",
            "assignment_question",
            lambda own, foreign: _row_payload(foreign, assignment_id=own.assignment_id),
            id="steal-row",
        ),
        pytest.param(
            "PUT",
            "assignment_question",
            lambda own, foreign: _row_payload(own, assignment_id=foreign.assignment_id),
            id="move-own-row-out",
        ),
        pytest.param(
            "PUT",
            "assignment_question/batch",
            lambda own, foreign: [_row_payload(own), _row_payload(foreign)],
            id="batch-update",
        ),
        pytest.param(
            "PUT",
            "assignment_question/batch",
            lambda own, foreign: [
                {"id": foreign.id, "question_id": foreign.question_id, "points": 99}
            ],
            id="batch-update-without-assignment-id",
        ),
        pytest.param(
            "PUT",
            "assignment_question/batch",
            lambda own, foreign: [
                _row_payload(own, assignment_id=foreign.assignment_id)
            ],
            id="batch-move-own-row-out",
        ),
        pytest.param(
            "PUT",
            "assignment_exercises",
            lambda own, foreign: {
                "isReading": False,
                "assignmentId": foreign.assignment_id,
                "idsToAdd": [own.question_id],
            },
            id="add-exercises",
        ),
        pytest.param(
            "PUT",
            "assignment_exercises",
            lambda own, foreign: {
                "isReading": False,
                "assignmentId": foreign.assignment_id,
                "idsToRemove": [foreign.id],
            },
            id="remove-exercises",
        ),
        pytest.param(
            "POST",
            "remove_assignment_questions",
            lambda own, foreign: [own.id, foreign.id],
            id="remove-rows",
        ),
        pytest.param(
            "POST",
            "reorder_assignment_questions",
            lambda own, foreign: [foreign.id, own.id],
            id="reorder-rows",
        ),
        pytest.param(
            "POST",
            "question",
            lambda own, foreign: _new_question_payload(
                "stray_question", foreign.assignment_id
            ),
            id="create-question",
        ),
        pytest.param(
            "POST",
            "copy_question",
            lambda own, foreign: {
                "original_question_id": own.question_id,
                "new_name": "stray_question",
                "copy_to_assignment": True,
                "assignment_id": foreign.assignment_id,
            },
            id="copy-question",
        ),
    ],
)
async def test_another_courses_assignment_cannot_be_changed(
    auth_instructor_client, own_row, foreign_row, method, path, build
):
    """Refused outright: neither course's assignment changes, even when part of
    the request was the caller's own to make."""
    before = [
        await _rows(own_row.assignment_id),
        await _rows(foreign_row.assignment_id),
    ]

    resp = await auth_instructor_client.request(
        method, f"/instructor/{path}", json=build(own_row, foreign_row)
    )

    assert resp.status_code == 404
    assert [
        await _rows(own_row.assignment_id),
        await _rows(foreign_row.assignment_id),
    ] == before
    assert await fetch_question("stray_question", basecourse=LATE_COURSE) is None


async def test_own_rows_can_be_updated_reordered_and_removed(
    auth_instructor_client, exercise_target
):
    """The course check lets an instructor's ordinary edits through, including
    a list that still names a row removed a moment ago."""
    first = await _make_row(exercise_target.id, (await _add_question("own_edit_q1")).id)
    second = await _make_row(
        exercise_target.id, (await _add_question("own_edit_q2")).id
    )

    async def send(method, path, body):
        resp = await auth_instructor_client.request(
            method, f"/instructor/{path}", json=body
        )
        assert resp.status_code == 200, resp.text
        return await _rows(exercise_target.id)

    rows = await send("PUT", "assignment_question", _row_payload(first, points=3))
    assert rows[first.id][1] == 3
    rows = await send(
        "PUT", "assignment_question/batch", [_row_payload(second, points=4)]
    )
    assert rows[second.id][1] == 4
    rows = await send("POST", "reorder_assignment_questions", [second.id, first.id])
    assert (rows[second.id][2], rows[first.id][2]) == (0, 1)
    rows = await send("POST", "remove_assignment_questions", [first.id])
    assert first.id not in rows
    rows = await send("POST", "remove_assignment_questions", [first.id, second.id])
    assert second.id not in rows


async def test_question_can_be_created_and_copied_into_own_assignment(
    auth_instructor_client, exercise_target
):
    resp = await auth_instructor_client.post(
        "/instructor/question",
        json=_new_question_payload("own_created_q", exercise_target.id),
    )
    assert resp.status_code == 201, resp.text
    created = await fetch_question("own_created_q", basecourse=LATE_COURSE)

    resp = await auth_instructor_client.post(
        "/instructor/copy_question",
        json={
            "original_question_id": created.id,
            "new_name": "own_copied_q",
            "copy_to_assignment": True,
            "assignment_id": exercise_target.id,
        },
    )
    assert resp.status_code == 201, resp.text
    copied_id = resp.json()["detail"]["question_id"]

    attached = {row[0] for row in (await _rows(exercise_target.id)).values()}
    assert {created.id, copied_id} <= attached


# ---------------------------------------------------------------------------
# Only a question's owner may change the question itself
# ---------------------------------------------------------------------------


async def _add_owned_question(name, owner):
    return await create_question(
        QuestionValidator(
            base_course=LATE_COURSE,
            name=name,
            chapter="ch1",
            subchapter="sub1",
            author="original author",
            htmlsrc="<p>original</p>",
            question="original source",
            timestamp=canonical_utcnow(),
            question_type="mchoice",
            is_private=False,
            from_source=False,
            review_flag=False,
            owner=owner,
        )
    )


def _update_question_payload(question):
    return {
        "id": question.id,
        "name": question.name,
        "source": "changed source",
        "question_type": "mchoice",
        "htmlsrc": "<p>changed</p>",
        "question_json": "{}",
    }


NOT_MINE = pytest.mark.parametrize(
    "stored_owner", [None, "", "someone_else"], ids=["unowned", "blank", "other"]
)


@NOT_MINE
@pytest.mark.parametrize("claim", ["stored", "me", "omitted"])
async def test_claiming_to_own_a_question_does_not_let_you_edit_it(
    auth_instructor_client, exercise_target, stored_owner, claim
):
    """The owner in the request proves nothing. The assignment's own settings
    are still saved: anyone may set the points for their own assignment."""
    question = await _add_owned_question(
        f"not_mine_{stored_owner}_{claim}", stored_owner
    )
    row = await _make_row(exercise_target.id, question.id)
    payload = _row_payload(
        row, points=4, htmlsrc="<p>changed</p>", author="me", tags="t", is_private=True
    )
    if claim != "omitted":
        payload["owner"] = {"stored": stored_owner, "me": "test_instructor"}[claim]

    resp = await auth_instructor_client.put(
        "/instructor/assignment_question/batch", json=[payload]
    )

    assert resp.status_code == 200, resp.text
    assert (await _rows(exercise_target.id))[row.id][1] == 4
    assert await fetch_question(question.name, basecourse=LATE_COURSE) == question


@pytest.mark.parametrize("claim", ["test_instructor", "someone_else", None])
async def test_owner_can_edit_their_question_from_the_builder(
    auth_instructor_client, exercise_target, claim
):
    question = await _add_owned_question(f"mine_batch_{claim}", "test_instructor")
    row = await _make_row(exercise_target.id, question.id)

    resp = await auth_instructor_client.put(
        "/instructor/assignment_question/batch",
        json=[_row_payload(row, points=4, htmlsrc="<p>changed</p>", owner=claim)],
    )

    assert resp.status_code == 200, resp.text
    after = await fetch_question(question.name, basecourse=LATE_COURSE)
    assert after.htmlsrc == "<p>changed</p>"
    assert after.owner == "test_instructor"


@NOT_MINE
async def test_update_question_refuses_anyone_but_the_owner(
    auth_instructor_client, stored_owner
):
    question = await _add_owned_question(f"not_mine_upd_{stored_owner}", stored_owner)

    resp = await auth_instructor_client.post(
        "/instructor/update_question", json=_update_question_payload(question)
    )

    assert resp.status_code == 403
    assert await fetch_question(question.name, basecourse=LATE_COURSE) == question


# ---------------------------------------------------------------------------
# Accommodations in another course
# ---------------------------------------------------------------------------


async def _accommodations(course_id):
    """A course's accommodations as they are in the database, keyed by id."""
    return {r["row_id"]: r for r in await fetch_all_deadline_exceptions(course_id)}


@pytest.fixture(scope="session")
async def foreign_accommodation(foreign_private_assignment):
    """An extension in a course the caller does not teach."""
    return await create_deadline_exception(
        foreign_private_assignment.course,
        "testuser1",
        None,
        3,
        None,
        foreign_private_assignment.id,
    )


@pytest.mark.parametrize("method, body", [("PUT", {"duedate": 99}), ("DELETE", None)])
async def test_another_courses_accommodation_cannot_be_changed(
    auth_instructor_client, foreign_accommodation, method, body
):
    before = await _accommodations(foreign_accommodation.course_id)
    assert foreign_accommodation.id in before

    resp = await auth_instructor_client.request(
        method, f"/instructor/accommodation/{foreign_accommodation.id}", json=body
    )

    assert resp.status_code == 404
    assert await _accommodations(foreign_accommodation.course_id) == before


@pytest.mark.parametrize(
    "path, build",
    [
        (
            "accommodation",
            lambda aid: {"sids": ["testuser1"], "assignment_id": aid, "duedate": 2},
        ),
        (
            "save_exception",
            lambda aid: {
                "sid": "testuser1",
                "time_limit": "",
                "due_date": 2,
                "visible": None,
                "assignment_id": aid,
                "allowLink": None,
            },
        ),
    ],
)
async def test_accommodation_cannot_name_another_courses_assignment(
    auth_instructor_client, foreign_private_assignment, path, build
):
    """The accommodations list shows assignment names, so this would reveal the
    name of a private assignment."""
    course = await fetch_course(LATE_COURSE)
    before = await _accommodations(course.id)

    resp = await auth_instructor_client.post(
        f"/instructor/{path}", json=build(foreign_private_assignment.id)
    )

    assert resp.status_code == 404
    assert await _accommodations(course.id) == before


@pytest.mark.parametrize("every_assignment", [True, False])
async def test_own_accommodation_can_be_created_updated_and_deleted(
    auth_instructor_client, exercise_target, every_assignment
):
    course = await fetch_course(LATE_COURSE)
    resp = await auth_instructor_client.post(
        "/instructor/accommodation",
        json={
            "sids": ["testuser1"],
            "assignment_id": None if every_assignment else exercise_target.id,
            "duedate": 2,
        },
    )
    assert resp.status_code == 200, resp.text
    row_id = resp.json()["detail"]["accommodations"][0]["id"]
    url = f"/instructor/accommodation/{row_id}"

    resp = await auth_instructor_client.put(url, json={"duedate": 5})
    assert resp.status_code == 200, resp.text
    assert (await _accommodations(course.id))[row_id]["duedate"] == 5

    resp = await auth_instructor_client.delete(url)
    assert resp.status_code == 200, resp.text
    assert row_id not in await _accommodations(course.id)
