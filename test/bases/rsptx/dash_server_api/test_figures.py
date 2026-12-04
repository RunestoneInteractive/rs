"""The shared outcome chart."""

import pandas as pd

import pytest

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


def test_chart_is_one_labelled_image():
    outcomes = _all_never_tried()
    heading, chart, table_view = chart_block(
        outcome_figure(outcomes), outcome_table(outcomes), heading="Exercises"
    )
    props = chart.to_plotly_json()["props"]
    assert props["role"] == "img"
    assert props["aria-label"].startswith("Exercises chart.")
