"""The shared dropdown field."""

import pytest
from dash import dcc, html

from rsptx.dash_server_api.controls import dropdown_field


def test_label_takes_the_id_the_dropdown_names_itself_with():
    field = dropdown_field("qo-chapter", "Chapter", "chapter", options=[])
    label, dropdown, status = field.children
    assert isinstance(label, html.Label)
    # Dash's button has aria-labelledby="qo-chapter-value-count qo-chapter-value".
    assert label.id == "qo-chapter-value-count"
    assert label.htmlFor == "qo-chapter"
    assert isinstance(dropdown, dcc.Dropdown) and dropdown.id == "qo-chapter"
    assert status.role == "status"


def test_field_names_its_options_for_dash_js():
    field = dropdown_field("qo-chapter", "Chapter", "chapter", options=[])
    assert field.to_plotly_json()["props"]["data-search-noun"] == "chapter"


def test_multi_choice_is_refused():
    with pytest.raises(ValueError):
        dropdown_field("x", "X", "x", options=[], multi=True)
