"""The shared outcome chart."""

import pandas as pd

import pytest
from dash import html

from rsptx.dash_server_api.figures import (
    _axis_labels,
    _short_label,
    _student_tick_step,
    chart_block,
    outcome_figure,
    outcome_table,
)
from rsptx.question_outcomes import QuestionRef, classify


def test_short_label_keeps_short_labels():
    assert _short_label("Q-3") == "Q-3"


def test_short_label_drops_a_pretext_title():
    label = "Exercise 5.9.1 Multiple-Choice, Not Randomized, One Answer."
    assert _short_label(label) == "Exercise 5.9.1"


def test_short_label_truncates_when_there_is_no_number():
    label = "a_very_long_div_id_with_no_number_in_it"
    assert _short_label(label) == "a_very_long_div_id_with…"


def test_axis_labels_are_unique():
    outcomes = pd.DataFrame(
        {"label": ["ActiveCode", "ActiveCode", "Q-1"], "name": ["ac1", "ac2", "q1"]}
    )
    assert _axis_labels(outcomes) == ["ActiveCode (ac1)", "ActiveCode (ac2)", "Q-1"]


def test_figure_has_a_trace_per_bucket_in_use():
    questions = [
        QuestionRef("a", "mchoice", "Q-1", True),
        QuestionRef("b", "poll", "Q-2", False),
    ]
    attempts = pd.DataFrame(
        [("s1", "a", True, True), ("s2", "b", None, None)],
        columns=["sid", "div_id", "first_correct", "ever_correct"],
    )
    fig = outcome_figure(classify(questions, ["s1", "s2"], attempts))
    assert [t.name for t in fig.data] == [
        "Correct on first try",
        "Tried (not auto-graded)",
        "Never tried",
    ]
    assert fig.layout.showlegend
    # page order reads top to bottom
    assert fig.layout.yaxis.autorange == "reversed"


@pytest.mark.parametrize(
    "top, step",
    [(1, 1), (4, 1), (8, 1), (9, 2), (16, 2), (30, 5), (75, 10), (200, 50)],
)
def test_student_tick_step_is_a_whole_number(top, step):
    assert _student_tick_step(top) == step


def test_small_class_gets_one_tick_per_student():
    questions = [QuestionRef("a", "mchoice", "Q-1", True)]
    students = ["s1", "s2", "s3", "s4"]
    attempts = pd.DataFrame(
        [("s1", "a", True, True)],
        columns=["sid", "div_id", "first_correct", "ever_correct"],
    )
    fig = outcome_figure(classify(questions, students, attempts))
    assert (fig.layout.xaxis.tick0, fig.layout.xaxis.dtick) == (0, 1)


def _all_never_tried():
    questions = [QuestionRef("a", "mchoice", "Q-1", True)]
    attempts = pd.DataFrame(
        [], columns=["sid", "div_id", "first_correct", "ever_correct"]
    )
    return classify(questions, ["s1", "s2"], attempts)


def test_legend_shows_for_a_single_bucket():
    fig = outcome_figure(_all_never_tried())
    assert [t.name for t in fig.data] == ["Never tried"]
    assert fig.layout.showlegend


def _exercises_block():
    outcomes = _all_never_tried()
    return chart_block(
        outcome_figure(outcomes), outcome_table(outcomes), heading="Exercises"
    )


def test_chart_is_one_labelled_image():
    heading, chart, table_view = _exercises_block()
    props = chart.to_plotly_json()["props"]
    assert props["role"] == "img"
    assert props["aria-label"] == (
        "Exercises chart. The same numbers are in the table below, "
        "under Show exercises as a table."
    )


def test_table_view_is_named_for_its_subject():
    heading, chart, table_view = _exercises_block()
    toggle, scroller = table_view.children
    assert toggle.children == "Show exercises as a table"
    # The table scrolls in a named, focusable region; the toggle stays out.
    props = scroller.to_plotly_json()["props"]
    assert (props["role"], props["tabIndex"]) == ("region", 0)
    assert props["aria-label"] == "Exercises table"
    caption = scroller.children.children[0]
    assert isinstance(caption, html.Caption) and caption.children == "Exercises"


def test_subject_can_differ_from_the_heading():
    outcomes = _all_never_tried()
    chart, table_view = chart_block(
        outcome_figure(outcomes), outcome_table(outcomes), subject="Question outcomes"
    )
    assert table_view.children[0].children == "Show question outcomes as a table"


def test_ungraded_cells_say_so_to_screen_readers():
    questions = [QuestionRef("b", "poll", "Q-2", False)]
    attempts = pd.DataFrame(
        [], columns=["sid", "div_id", "first_correct", "ever_correct"]
    )
    table = outcome_table(classify(questions, ["s1"], attempts))
    cells = table.children[1].children[0].children
    first_try = cells[2].children
    dash_mark, hidden = first_try.children
    assert dash_mark.to_plotly_json()["props"]["aria-hidden"] == "true"
    assert (hidden.children, hidden.className) == ("not graded", "visually-hidden")


def test_name_column_headers_are_left_aligned():
    header = outcome_table(_all_never_tried()).children[0].children
    assert header.children[0].className == "dash-text"
