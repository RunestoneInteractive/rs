"""
Tests for the instructor's course settings page on the admin server.

Covers the ActiveCode autocomplete setting: the page shows the course's
``ac_autocomplete`` attribute (``on_request`` when unset), and saving it goes
through the generic ``update_course_setting`` attribute path.
"""

import pytest

pytestmark = pytest.mark.asyncio(loop_scope="session")


def _selected(html, value):
    return f'<option value="{value}" selected>' in html


async def test_autocomplete_setting_round_trip(auth_admin_instructor_client):
    client = auth_admin_instructor_client

    resp = await client.get("/instructor/course_settings")
    assert resp.status_code == 200
    assert 'id="ac_autocomplete"' in resp.text
    assert _selected(resp.text, "on_request")

    try:
        resp = await client.post(
            "/instructor/update_course_setting",
            json={"setting": "ac_autocomplete", "value": "as_you_type"},
        )
        assert resp.status_code == 200
        assert resp.json()["success"] is True

        resp = await client.get("/instructor/course_settings")
        assert _selected(resp.text, "as_you_type")
        assert not _selected(resp.text, "on_request")
    finally:
        await client.post(
            "/instructor/update_course_setting",
            json={"setting": "ac_autocomplete", "value": "on_request"},
        )
