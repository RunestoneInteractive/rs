"""The page shell every application page extends."""

import re

import pytest

from rsptx.templates.core import get_shared_templates

DEFAULT_NAVBAR = '{% extends "_base.html" %}'
OWN_NAVBAR = (
    '{% extends "_base.html" %}'
    '{% block navbar %}<nav><a href="/">Home</a></nav>{% endblock %}'
)


def _body(source):
    html = get_shared_templates().env.from_string(source).render(course={}, user=None)
    return html[html.index("<body>") :]


@pytest.mark.parametrize("source", [DEFAULT_NAVBAR, OWN_NAVBAR])
def test_the_first_link_skips_to_the_main_content(source):
    body = _body(source)
    first_control = re.search(r"<(a|button|input|select|textarea)\b[^>]*>", body)

    assert first_control.group() == '<a class="skip-link" href="#main-content">'
    assert body.count('id="main-content"') == 1
    assert '<main id="main-content">' in body
