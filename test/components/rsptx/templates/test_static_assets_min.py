import re
from types import SimpleNamespace

import pytest

from rsptx.templates import core

# Both shared MathJax configs must agree: the builder page loads static_assets_min.html, while
# doAssignment, the peer pages and the question editor load static_assets.html. If they differ,
# the builder preview and the student page typeset the same text differently.
STATIC_ASSETS_TEMPLATES = ["common/static_assets_min.html", "common/static_assets.html"]


def _render_static_assets(name):
    templates = core.get_jinja_templates("")
    template = templates.env.get_template(name)
    return template.render(
        course=SimpleNamespace(course_name="thinkcspy"),
        wp_imports={"css": [], "js": []},
    )


@pytest.mark.parametrize("name", STATIC_ASSETS_TEMPLATES)
def test_static_assets_does_not_use_dollar_as_inline_math_delimiter(name):
    """The assignment builder previews text such as "$5 and $10", which must not
    be typeset as math. Math uses \\( and \\) to match PreTeXt (#1155, #1517)."""
    rendered = _render_static_assets(name)

    match = re.search(r"inlineMath:\s*(\[\[.*?\]\])\s*,", rendered)
    assert match, "inlineMath setting not found in " + name
    assert "'$'" not in match.group(1)
    assert "'\\\\('" in match.group(1)
