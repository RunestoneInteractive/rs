"""
Tests for the instructor dashboard's Students Online page.

The page lists the students whose ``user_courses.last_access`` falls inside a
window the instructor picks, leaving out the course's own instructors and TAs.
"""

import datetime

import pytest
import pytest_asyncio
from sqlalchemy import update

pytestmark = pytest.mark.asyncio(loop_scope="session")

from rsptx.db.async_session import async_session  # noqa: E402
from rsptx.db.crud import (  # noqa: E402
    create_user,
    create_user_course_entry,
    fetch_course,
    fetch_courses_for_user,
    fetch_recently_active_students,
    fetch_user,
)
from rsptx.db.models import AuthUserValidator, UserCourse  # noqa: E402
from rsptx.response_helpers.core import canonical_utcnow  # noqa: E402

COURSE = "admin_copy_target"
URL = "/instructor/students_online"


async def _enroll(username, course, minutes_ago):
    """Create ``username`` if needed, enroll them in ``course`` and mark them
    last active ``minutes_ago`` minutes ago."""
    user = await fetch_user(username)
    if user is None:
        user = await create_user(
            AuthUserValidator(
                username=username,
                first_name=username.title(),
                last_name="Online",
                password="xxx",
                email=f"{username}@example.com",
                course_name=course.course_name,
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
    if not await fetch_courses_for_user(user.id, course_id=course.id):
        await create_user_course_entry(user.id, course.id)
    async with async_session.begin() as session:
        await session.execute(
            update(UserCourse)
            .where(UserCourse.user_id == user.id, UserCourse.course_id == course.id)
            .values(
                last_access=canonical_utcnow() - datetime.timedelta(minutes=minutes_ago)
            )
        )
    return user


@pytest_asyncio.fixture
async def activity(admin_instructor_user):
    """Two recent students, one from yesterday, and a recently active
    instructor who must not be listed."""
    course = await fetch_course(COURSE)
    await _enroll("online_recent", course, 2)
    await _enroll("online_ten", course, 10)
    await _enroll("online_yesterday", course, 60 * 20)
    await _enroll(admin_instructor_user.username, course, 1)
    return course


async def test_window_and_order(activity):
    since = canonical_utcnow() - datetime.timedelta(minutes=15)
    students = await fetch_recently_active_students(activity.id, since)
    assert [s["username"] for s in students] == ["online_recent", "online_ten"]


async def test_wider_window_includes_older_activity(activity):
    since = canonical_utcnow() - datetime.timedelta(days=1)
    names = [
        s["username"] for s in await fetch_recently_active_students(activity.id, since)
    ]
    assert names == ["online_recent", "online_ten", "online_yesterday"]


async def test_page_defaults_to_fifteen_minutes(auth_admin_instructor_client, activity):
    resp = await auth_admin_instructor_client.get(URL)
    assert resp.status_code == 200
    assert "online_recent" in resp.text
    assert "online_ten" in resp.text
    assert "online_yesterday" not in resp.text
    assert "<td>test_admin_instructor</td>" not in resp.text
    assert "<td>online_recent</td>" in resp.text
    assert '<option value="15" selected>' in resp.text
    assert "2 students" in resp.text


async def test_page_honours_the_dropdown(auth_admin_instructor_client, activity):
    resp = await auth_admin_instructor_client.get(URL, params={"minutes": 1440})
    assert resp.status_code == 200
    assert "online_yesterday" in resp.text
    assert "20 hr ago" in resp.text
    assert '<option value="1440" selected>' in resp.text


async def test_unknown_window_falls_back(auth_admin_instructor_client, activity):
    resp = await auth_admin_instructor_client.get(URL, params={"minutes": 99999})
    assert resp.status_code == 200
    assert '<option value="15" selected>' in resp.text
    assert "online_yesterday" not in resp.text


async def test_students_cannot_see_it(auth_noneditor_client):
    resp = await auth_noneditor_client.get(URL, follow_redirects=False)
    assert resp.status_code != 200 or "Students Online" not in resp.text
