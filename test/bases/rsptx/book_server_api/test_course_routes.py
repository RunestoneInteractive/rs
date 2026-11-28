"""Focused course-home navigation tests."""

import pytest

pytestmark = pytest.mark.asyncio(loop_scope="session")


async def test_delegated_grader_course_home_links_to_grader(
    auth_book_client, monkeypatch
):
    async def delegated_grader(_course_id, _user_id):
        return True

    monkeypatch.setattr(
        "rsptx.book_server_api.routers.course.is_course_grader",
        delegated_grader,
    )

    response = await auth_book_client.get("/course/index")

    assert response.status_code == 200
    assert "Grader Links" in response.text
    assert 'href="/assignment/instructor/grader">Open Grader</a>' in response.text
    assert "Instructor Dashboard" not in response.text
