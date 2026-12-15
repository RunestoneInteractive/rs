import re
from types import SimpleNamespace

from rsptx.templates import core


def _render_static_assets_min():
    templates = core.get_jinja_templates("")
    template = templates.env.get_template("common/static_assets_min.html")
    return template.render(
        course=SimpleNamespace(course_name="thinkcspy"),
        wp_imports={"css": [], "js": []},
    )


def test_static_assets_min_does_not_use_dollar_as_inline_math_delimiter():
    """The assignment builder previews text such as "$5 and $10", which must not
    be typeset as math. Math uses \\( and \\) to match PreTeXt (#1155, #1517)."""
    rendered = _render_static_assets_min()

    match = re.search(r"inlineMath:\s*(\[\[.*?\]\])\s*,", rendered)
    assert match, "inlineMath setting not found in static_assets_min.html"
    assert "'$'" not in match.group(1)
    assert "'\\\\('" in match.group(1)
