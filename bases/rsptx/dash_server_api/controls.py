"""
Form controls shared by the visualization pages.
"""

from dash import dcc, html


def dropdown_field(dropdown_id: str, label: str, noun: str, **dropdown_props):
    """A labelled single-choice ``dcc.Dropdown``.

    Dash's dropdown button names itself with
    ``aria-labelledby="<id>-value-count <id>-value"``, which overrides a
    ``<label for>``: screen readers hear the value but never the label.  The
    ``-value-count`` element only exists while several values are chosen, so on
    a single-choice dropdown the label can take that id and become the first
    part of the button's name ("Chapter Variables and Operators").  Check this
    still holds after upgrading Dash.

    :param noun: one option, e.g. ``"chapter"``.  ``assets/dash.js`` uses it to
        name the dropdown's search box ("Search chapters") and to announce, in
        the field's status paragraph, how many options match what is typed.
    """
    if dropdown_props.get("multi"):
        # A multi-choice dropdown renders its own -value-count element.
        raise ValueError("dropdown_field is for single-choice dropdowns")
    return html.Div(
        [
            html.Label(label, htmlFor=dropdown_id, id=f"{dropdown_id}-value-count"),
            dcc.Dropdown(id=dropdown_id, **dropdown_props),
            html.P(role="status", className="visually-hidden dash-search-status"),
        ],
        className="dash-field",
        **{"data-search-noun": noun},
    )
