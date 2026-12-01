"""
Functional tests for the student progress report route in the assignment
server (``GET /student/studentreport``), plus a unit test for the
``_build_chapter_progress`` helper that ports the legacy dashboard's
book-completion logic.

The seeded test DB has ``testuser1`` in the ``PTXSB`` course with no
chapters, assignments, or activity, so the functional tests exercise the
rendering / download paths against an empty report. The unit test covers the
status-rollup logic directly with lightweight fake objects.
"""

from types import SimpleNamespace

import pytest

from rsptx.assignment_server_api.routers.student import _build_chapter_progress

# Applied to the async route tests below; the pure helper test is synchronous.
asyncio_session = pytest.mark.asyncio(loop_scope="session")


# ---------------------------------------------------------------------------
# Unit test: _build_chapter_progress
# ---------------------------------------------------------------------------


def test_build_chapter_progress_status_rollup():
    """Chapter status rolls up from subchapter progress: completed only when
    every subchapter is complete, started when any progress exists, otherwise
    not started. Every book subchapter is listed; one with no progress row
    counts as not started."""
    chapters = [
        SimpleNamespace(id=1, chapter_label="ch1", chapter_name="Chapter One"),
        SimpleNamespace(id=2, chapter_label="ch2", chapter_name="Chapter Two"),
        SimpleNamespace(id=3, chapter_label="ch3", chapter_name="Chapter Three"),
    ]
    subchapters = [
        SimpleNamespace(chapter_id=1, sub_chapter_label="s1", sub_chapter_name="Sub 1"),
        SimpleNamespace(chapter_id=1, sub_chapter_label="s2", sub_chapter_name="Sub 2"),
        SimpleNamespace(chapter_id=2, sub_chapter_label="s3", sub_chapter_name="Sub 3"),
        SimpleNamespace(chapter_id=3, sub_chapter_label="s4", sub_chapter_name="Sub 4"),
        SimpleNamespace(chapter_id=4, sub_chapter_label="s5", sub_chapter_name="Sub 5"),
        SimpleNamespace(chapter_id=4, sub_chapter_label="s6", sub_chapter_name="Sub 6"),
    ]
    chapters.append(
        SimpleNamespace(id=4, chapter_label="ch4", chapter_name="Chapter Four")
    )
    # ch1: one complete + one started -> "started"
    # ch2: all complete -> "completed"
    # ch3: no progress -> "notstarted"
    # ch4: one complete, the other has no progress row -> "started"
    progress = [
        SimpleNamespace(chapter_id="ch1", sub_chapter_id="s1", status=1),
        SimpleNamespace(chapter_id="ch1", sub_chapter_id="s2", status=0),
        SimpleNamespace(chapter_id="ch2", sub_chapter_id="s3", status=1),
        SimpleNamespace(chapter_id="ch4", sub_chapter_id="s5", status=1),
    ]

    result = _build_chapter_progress(chapters, subchapters, progress)

    assert [c["label"] for c in result] == [
        "Chapter One",
        "Chapter Two",
        "Chapter Three",
        "Chapter Four",
    ]
    assert [c["status"] for c in result] == [
        "started",
        "completed",
        "notstarted",
        "started",
    ]

    # Subchapter labels are mapped to their human-readable names, and every
    # book subchapter is listed in book order.
    assert result[0]["subchapters"] == [
        {"label": "Sub 1", "status": "completed"},
        {"label": "Sub 2", "status": "started"},
    ]
    assert result[1]["subchapters"] == [{"label": "Sub 3", "status": "completed"}]
    assert result[2]["subchapters"] == [{"label": "Sub 4", "status": "notstarted"}]
    assert result[3]["subchapters"] == [
        {"label": "Sub 5", "status": "completed"},
        {"label": "Sub 6", "status": "notstarted"},
    ]


# ---------------------------------------------------------------------------
# GET /student/studentreport
# ---------------------------------------------------------------------------


@asyncio_session
async def test_student_report_renders(auth_assignment_client):
    """A student can load their own progress report (HTML)."""
    resp = await auth_assignment_client.get("/student/studentreport")
    assert resp.status_code == 200
    assert "text/html" in resp.headers["content-type"]
    assert "Student Report" in resp.text


@asyncio_session
async def test_student_report_dlcsv(auth_assignment_client):
    """The dlcsv action streams the activity history as a CSV download."""
    resp = await auth_assignment_client.get("/student/studentreport?action=dlcsv")
    assert resp.status_code == 200
    assert "text/csv" in resp.headers["content-type"]
    assert "data_for_testuser1.csv" in resp.headers["content-disposition"]


@asyncio_session
async def test_student_report_dlcode(auth_assignment_client):
    """The dlcode action streams the code history as a CSV download."""
    resp = await auth_assignment_client.get("/student/studentreport?action=dlcode")
    assert resp.status_code == 200
    assert "text/csv" in resp.headers["content-type"]
    assert "code_for_testuser1.csv" in resp.headers["content-disposition"]


@asyncio_session
async def test_instructor_can_view_student(auth_instructor_client):
    """An instructor can view a specific student's report via ?id=."""
    resp = await auth_instructor_client.get("/student/studentreport?id=testuser1")
    assert resp.status_code == 200
    assert "Student Report" in resp.text


# ---------------------------------------------------------------------------
# _sync_assignment_total -- opening an assignment must not clobber a pinned total
# ---------------------------------------------------------------------------


async def _scratch_assignment(name):
    """Create a bare assignment in testuser1's course and return its id."""
    import datetime

    from rsptx.db.crud import create_assignment, fetch_course, fetch_user
    from rsptx.db.models import AssignmentValidator

    user = await fetch_user("testuser1")
    course = await fetch_course(user.course_name)
    assignment = await create_assignment(
        AssignmentValidator(
            course=course.id,
            name=name,
            points=10,
            released=False,
            description="sync_assignment_total test",
            duedate=datetime.datetime(2099, 1, 1),
            visible=True,
            from_source=False,
            is_peer=False,
            current_index=0,
            peer_async_visible=False,
        )
    )
    return assignment.id


@asyncio_session
async def test_sync_assignment_total_creates_missing_grade(auth_assignment_client):
    """With no grades row yet, the computed total is written out."""
    from rsptx.assignment_server_api.routers.student import _sync_assignment_total
    from rsptx.db.crud import fetch_grade, fetch_user

    user = await fetch_user("testuser1")
    assignment_id = await _scratch_assignment("sync_total_create_test")

    await _sync_assignment_total(user, assignment_id, 5)

    grade = await fetch_grade(user.id, assignment_id)
    assert grade is not None
    assert grade.score == 5
    assert not grade.manual_total


@asyncio_session
async def test_sync_assignment_total_updates_stale_grade(auth_assignment_client):
    """An existing non-manual total is moved to the newly computed value."""
    from rsptx.assignment_server_api.routers.student import _sync_assignment_total
    from rsptx.db.crud import fetch_grade, fetch_user

    user = await fetch_user("testuser1")
    assignment_id = await _scratch_assignment("sync_total_update_test")

    await _sync_assignment_total(user, assignment_id, 3)
    await _sync_assignment_total(user, assignment_id, 8)

    grade = await fetch_grade(user.id, assignment_id)
    assert grade.score == 8


@asyncio_session
async def test_sync_assignment_total_preserves_manual_total(auth_assignment_client):
    """Regression: a total pinned by the instructor must survive the student
    simply opening the assignment. This used to overwrite it silently."""
    from rsptx.assignment_server_api.routers.student import _sync_assignment_total
    from rsptx.db.crud import fetch_grade, fetch_user, set_manual_total

    user = await fetch_user("testuser1")
    assignment_id = await _scratch_assignment("sync_total_manual_test")

    await set_manual_total(user.id, assignment_id, user.course_name, 42)
    grade = await fetch_grade(user.id, assignment_id)
    assert grade.manual_total
    assert grade.score == 42

    await _sync_assignment_total(user, assignment_id, 1)

    grade = await fetch_grade(user.id, assignment_id)
    assert grade.manual_total
    assert grade.score == 42


# ---------------------------------------------------------------------------
# doAssignment -- an assignment from another course must not be workable
# ---------------------------------------------------------------------------


async def _scratch_assignment_in(course_name, name, **overrides):
    """Create a bare assignment in ``course_name`` and return it."""
    import datetime

    from rsptx.db.crud import create_assignment, fetch_course
    from rsptx.db.models import AssignmentValidator

    course = await fetch_course(course_name)
    fields = dict(
        course=course.id,
        name=name,
        points=10,
        released=False,
        description="wrong course test",
        duedate=datetime.datetime(2099, 1, 1),
        visible=True,
        from_source=False,
        is_peer=False,
        current_index=0,
        peer_async_visible=False,
    )
    fields.update(overrides)
    return await create_assignment(AssignmentValidator(**fields))


@asyncio_session
async def test_do_assignment_wrong_course_redirects(auth_student_client):
    """Issue #1494: a direct link to an assignment that belongs to a course
    other than the student's active one must not open the assignment. The
    student is sent to My Courses, which names both courses and can switch
    them back to the link they clicked."""
    from rsptx.db.crud import fetch_user

    user = await fetch_user("testuser1")
    other_course = (
        "test_course_1" if user.course_name != "test_course_1" else "PTXSB"
    )
    assignment = await _scratch_assignment_in(other_course, "wrong_course_test")

    resp = await auth_student_client.get(
        f"/student/doAssignment?assignment_id={assignment.id}"
    )

    assert resp.status_code in (302, 307)
    location = resp.headers["location"]
    assert location.startswith("/admin/auth/my_courses")
    assert f"requested_course={other_course}" in location
    assert f"current_course={user.course_name}" in location
    assert "requested_assignment=wrong_course_test" in location
    # ...and back to the assignment once they switch.
    assert f"doAssignment%3Fassignment_id%3D{assignment.id}" in location


@asyncio_session
async def test_do_assignment_own_course_not_redirected(auth_student_client):
    """The guard must not fire for an assignment in the student's own course.

    The page renders the student's base book, so BOOK_PATH must hold a built
    PTXSB (the seeded user's course)."""
    from rsptx.db.crud import fetch_user

    user = await fetch_user("testuser1")
    assignment = await _scratch_assignment_in(user.course_name, "right_course_test")

    resp = await auth_student_client.get(
        f"/student/doAssignment?assignment_id={assignment.id}"
    )

    assert resp.status_code == 200
    assert "my_courses" not in resp.headers.get("location", "")


@asyncio_session
async def test_peer_link_follows_peer_assignments_on_shared_base(
    auth_student_client, monkeypatch, tmp_path
):
    """With PreTeXt student pages on (the default) but no ``_base.html`` in the
    book, the page falls back to the shared ``_base.html``, whose navbar
    ignores ebook_config_override. It must still hide "Peer Instruction
    (Student)" until the course has a peer assignment."""
    from rsptx.configuration import settings
    from rsptx.db.crud import fetch_user
    from rsptx.db.crud.assignment import delete_assignment

    # An empty book folder, so the book-first loader finds no _base.html.
    monkeypatch.setattr(settings, "book_path", str(tmp_path))
    user = await fetch_user("testuser1")

    resp = await auth_student_client.get("/student/chooseAssignment")
    assert resp.status_code == 200
    assert "Peer Instruction (Student)" not in resp.text

    # Hidden on purpose: any peer assignment brings the link back.
    peer = await _scratch_assignment_in(
        user.course_name, "peer_link_test", is_peer=True, visible=False
    )
    try:
        resp = await auth_student_client.get("/student/chooseAssignment")
        assert resp.status_code == 200
        assert "Peer Instruction (Student)" in resp.text
    finally:
        await delete_assignment(peer.id)
