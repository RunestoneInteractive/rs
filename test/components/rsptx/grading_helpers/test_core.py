from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from rsptx.grading_helpers import core


def _assignment(enforce_due=True, course=1, duedate=datetime(2026, 6, 1, 23, 59, 0)):
    return SimpleNamespace(enforce_due=enforce_due, course=course, duedate=duedate)


def _patch_crud(assignment, accommodation=None, has_late=False):
    """Patch the three crud calls has_late_submission depends on."""
    return (
        patch.object(core, "fetch_one_assignment", AsyncMock(return_value=assignment)),
        patch.object(
            core, "fetch_deadline_exception", AsyncMock(return_value=accommodation)
        ),
        patch.object(
            core, "has_submissions_after_deadline", AsyncMock(return_value=has_late)
        ),
    )


def test_sample():
    assert core is not None


async def test_returns_false_when_due_date_not_enforced():
    # When the instructor does not enforce the due date nothing counts as late
    # and we should never bother querying useinfo.
    a, d, h = _patch_crud(_assignment(enforce_due=False), has_late=True)
    with a, d, h as has_submissions:
        result = await core.has_late_submission("student1", 42)
    assert result is False
    has_submissions.assert_not_called()


async def test_returns_true_when_student_has_late_work():
    a, d, h = _patch_crud(_assignment(), accommodation=None, has_late=True)
    with a, d, h:
        result = await core.has_late_submission("student1", 42)
    assert result is True


async def test_returns_false_when_no_late_work():
    a, d, h = _patch_crud(_assignment(), accommodation=None, has_late=False)
    with a, d, h:
        result = await core.has_late_submission("student1", 42)
    assert result is False


async def test_deadline_passed_to_query_in_utc():
    # duedate is stored as naive UTC and is used unchanged as the cutoff.
    a, d, h = _patch_crud(_assignment(duedate=datetime(2026, 6, 1, 23, 59, 0)))
    with a, d, h as has_submissions:
        await core.has_late_submission("student1", 42)
    args = has_submissions.call_args.args
    assert args[0] == "student1"
    assert args[1] == 42
    assert args[2] == datetime(2026, 6, 1, 23, 59, 0)


async def test_accommodation_extends_deadline():
    # A 3 day accommodation should push the cutoff three days later.
    accommodation = SimpleNamespace(duedate=3)
    a, d, h = _patch_crud(
        _assignment(duedate=datetime(2026, 6, 1, 23, 59, 0)),
        accommodation=accommodation,
    )
    with a, d, h as has_submissions:
        await core.has_late_submission("student1", 42)
    assert has_submissions.call_args.args[2] == datetime(2026, 6, 4, 23, 59, 0)


async def test_due_date_is_not_shifted_by_any_timezone():
    # duedate is already UTC, so the cutoff must be passed through untouched no
    # matter what the ambient local timezone of the process happens to be. This
    # guards against someone reintroducing a course-local -> UTC conversion.
    duedate = datetime(2026, 6, 1, 23, 59, 0)
    a, d, h = _patch_crud(_assignment(duedate=duedate))
    with a, d, h as has_submissions:
        await core.has_late_submission("student1", 42)
    assert has_submissions.call_args.args[2] == duedate


def _student():
    return SimpleNamespace(
        username="student1", course_name="course1", course_id=1, id=7
    )


def _answer_submission(div_id="q1"):
    return SimpleNamespace(
        div_id=div_id,
        selector_id=None,
        event="mChoice",
        act="answer:1:correct",
        course_name="course1",
        assignment_id=42,
        correct=True,
        percent=1.0,
    )


def _score_spec(**kw):
    from rsptx.validation.schemas import ScoringSpecification

    defaults = dict(
        assigned=True,
        max_score=10,
        score=0,
        assignment_id=42,
        which_to_grade="last_answer",
        how_to_score="pct_correct",
        username="",
        comment="",
        question_id=3,
    )
    defaults.update(kw)
    return ScoringSpecification(**defaults)


def _upsert_mock(stored=None):
    """Stand in for ``upsert_question_grade_entry``.

    By default the row takes the submitted score. Pass ``stored`` (a score) to
    act as if the database kept a score that was already there, the way it does
    when the first answer or a better one is already saved.
    """

    async def upsert(sid, course_name, qid, grade, policy, max_score=None):
        if stored is None:
            return SimpleNamespace(score=grade, comment="autograded"), True
        return SimpleNamespace(score=stored, comment="autograded"), False

    return AsyncMock(side_effect=upsert)


def _patch_scoring(existing_grade, score_spec=None, stored=None):
    """Patch everything grade_submission touches around the question grade."""
    return (
        patch.object(core, "fetch_deadline_exception", AsyncMock(return_value=None)),
        patch.object(
            core, "is_assigned", AsyncMock(return_value=score_spec or _score_spec())
        ),
        patch.object(
            core, "fetch_question_grade", AsyncMock(return_value=existing_grade)
        ),
        patch.object(core, "upsert_question_grade_entry", _upsert_mock(stored)),
        patch.object(core, "compute_total_score", AsyncMock()),
        patch.object(core, "score_one_answer", AsyncMock(return_value=10)),
    )


async def test_student_submission_leaves_a_hand_entered_grade_alone():
    # Issue #1515: an instructor's grade was overwritten by the autograder the
    # next time the student saved the question.
    grade = SimpleNamespace(id=1, score=3, comment="see me after class")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(grade)
    with dl, assigned, fetch, upsert as ups, total as tot, score_one:
        spec = await core.grade_submission(_student(), _answer_submission())

    assert spec.score == 3
    assert spec.comment == "see me after class"
    ups.assert_not_called()
    tot.assert_not_called()


async def test_a_grade_saved_with_no_comment_is_still_protected():
    # The grading page stamps this marker when the instructor types no comment.
    from rsptx.grading_helpers.comments import MANUAL_COMMENT

    grade = SimpleNamespace(id=1, score=3, comment=MANUAL_COMMENT)
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(grade)
    with dl, assigned, fetch, upsert as ups, total, score_one:
        spec = await core.grade_submission(_student(), _answer_submission())

    assert spec.score == 3
    ups.assert_not_called()


async def test_autograded_rows_are_still_rescored():
    grade = SimpleNamespace(id=1, score=3, comment="autograded")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(grade)
    with dl, assigned, fetch, upsert as ups, total as tot, score_one:
        spec = await core.grade_submission(_student(), _answer_submission())

    assert spec.score == 10
    assert ups.await_args.kwargs["policy"] == "last"
    tot.assert_awaited()


async def test_total_score_response_includes_reading_points_without_rounding():
    from rsptx.validation.schemas import ScoringSpecification

    spec = ScoringSpecification(assigned=True, assignment_id=42)
    rows = [
        (SimpleNamespace(score=3, comment="autograded"), 3),
        (SimpleNamespace(score=1.24, comment="autograded"), 2),
    ]
    grade = SimpleNamespace(score=0, manual_total=False)
    with (
        patch.object(
            core, "fetch_assignment_scores_with_points", AsyncMock(return_value=rows)
        ) as fetch,
        patch.object(core, "fetch_grade", AsyncMock(return_value=grade)),
        patch.object(core, "upsert_grade", AsyncMock()) as upsert,
        patch.object(core, "attempt_lti1p3_score_update", AsyncMock()),
        patch.object(core, "schedule_lti1p1_score_push", AsyncMock()),
    ):
        total = await core.compute_total_score(spec, _student())

    assert fetch.await_args.args == (42, "course1", "student1")
    assert total == 4.24
    assert grade.score == 4.24
    assert upsert.await_args.args[0] is grade
    assert spec.model_dump()["total_score"] == 4.24


async def test_total_an_instructor_pinned_survives_a_new_answer():
    # "Set total" in the gradebook pins the assignment total. The batch regrade
    # already leaves a pinned total alone; a student's next answer used to
    # replace it with the sum of the question grades.
    spec = _score_spec()
    rows = [(SimpleNamespace(score=3, comment="autograded"), 3)]
    grade = SimpleNamespace(score=42, manual_total=True)
    with (
        patch.object(
            core, "fetch_assignment_scores_with_points", AsyncMock(return_value=rows)
        ),
        patch.object(core, "fetch_grade", AsyncMock(return_value=grade)),
        patch.object(core, "upsert_grade", AsyncMock()) as upsert,
        patch.object(core, "attempt_lti1p3_score_update", AsyncMock()) as lti1p3,
        patch.object(core, "schedule_lti1p1_score_push", AsyncMock()) as lti1p1,
    ):
        total = await core.compute_total_score(spec, _student())

    assert grade.score == 42
    # The assignment page shows the student the sum of their question scores.
    assert total == spec.total_score == 3
    upsert.assert_not_called()
    lti1p3.assert_not_called()
    lti1p1.assert_not_called()


async def test_last_answer_selectquestion_grade_is_stored_under_the_selector():
    # The grade is looked up by the selector_id, so it must be created under the
    # selector_id too. Creating it under the chosen question's div_id meant the
    # lookup never found it, and every later save tried to insert it again and
    # hit the question_grades unique index.
    submission = _answer_submission(div_id="real_q")
    submission.selector_id = "selector_q"
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(None)
    with dl, assigned, fetch as fch, upsert as ups, total, score_one:
        await core.grade_submission(_student(), submission)

    assert fch.await_args.args[2] == "selector_q"
    assert ups.await_args.args[2] == "selector_q"


async def test_first_answer_scores_the_first_submission():
    # The book server saves the answer row before grading, so the first answer
    # must be recognised by the missing grade row, not an empty answer table.
    spec = _score_spec(which_to_grade="first_answer")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(None, spec)
    with dl, assigned, fetch, upsert as ups, total as tot, score_one:
        result = await core.grade_submission(_student(), _answer_submission())

    assert result.score == 10
    assert ups.await_args.args[2:] == ("q1", 10)
    assert ups.await_args.kwargs["policy"] == "first"
    tot.assert_awaited()


async def test_first_answer_keeps_the_first_score():
    grade = SimpleNamespace(id=1, score=4, comment="autograded")
    spec = _score_spec(which_to_grade="first_answer")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(grade, spec)
    with dl, assigned, fetch, upsert as ups, total as tot, score_one:
        result = await core.grade_submission(_student(), _answer_submission())

    assert result.score == 4
    ups.assert_not_called()
    tot.assert_not_called()


async def test_first_answer_that_loses_a_race_reports_the_stored_score():
    # Two first submissions arrive together: both see no grade row, and the
    # other one is stored first. This one must report the stored score, not its
    # own, and leave the total to the request that wrote the row.
    spec = _score_spec(which_to_grade="first_answer")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(None, spec, 4)
    with dl, assigned, fetch, upsert, total as tot, score_one:
        result = await core.grade_submission(_student(), _answer_submission())

    assert result.score == 4
    tot.assert_not_called()


async def test_best_answer_passes_the_assignment_maximum():
    # The database replaces a stored score above the maximum (one earned where
    # the question is worth more), so it has to be told the maximum.
    spec = _score_spec(which_to_grade="best_answer", max_score=1)
    grade = SimpleNamespace(id=1, score=2, comment="autograded")
    dl, assigned, fetch, upsert, total, _ = _patch_scoring(grade, spec)
    score_one = patch.object(core, "score_one_answer", AsyncMock(return_value=1))
    with dl, assigned, fetch, upsert as ups, total as tot, score_one:
        result = await core.grade_submission(_student(), _answer_submission())

    assert result.score == 1
    assert ups.await_args.kwargs == {"policy": "best", "max_score": 1}
    tot.assert_awaited()


async def test_best_answer_keeps_a_higher_score_within_the_maximum():
    grade = SimpleNamespace(id=1, score=8, comment="autograded")
    spec = _score_spec(which_to_grade="best_answer", max_score=10)
    dl, assigned, fetch, upsert, total, _ = _patch_scoring(grade, spec, 8)
    score_one = patch.object(core, "score_one_answer", AsyncMock(return_value=5))
    with dl, assigned, fetch, upsert, total as tot, score_one:
        result = await core.grade_submission(_student(), _answer_submission())

    assert result.score == 8
    tot.assert_not_called()


async def test_reading_page_score_leaves_a_hand_entered_grade_alone():
    from rsptx.validation.schemas import ReadingAssignmentSpec

    grade = SimpleNamespace(id=1, score=2, comment="graded by hand")
    reading = ReadingAssignmentSpec(
        activities_required=3, question_id=3, assignment_id=42, points=5, name="page1"
    )
    with (
        patch.object(core, "fetch_question_grade", AsyncMock(return_value=grade)),
        patch.object(core, "upsert_question_grade_entry", AsyncMock()) as upsert,
    ):
        with patch.object(core, "compute_total_score", AsyncMock()) as total:
            await core.score_reading_page(reading, _student())

    upsert.assert_not_called()
    total.assert_not_called()


def _run_submission(event="activecode", act="run"):
    """What ``/logger/runlog`` hands the grader for an activecode run."""
    return SimpleNamespace(
        div_id="q1",
        selector_id=None,
        event=event,
        act=act,
        course_name="course1",
        assignment_id=42,
        correct=None,
        percent=None,
    )


async def test_a_run_scores_a_question_graded_on_interaction():
    # A program with no unit tests is only ever logged by runlog; scored on
    # interaction, running it is the whole requirement.
    spec = _score_spec(which_to_grade="first_answer", how_to_score="interact")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(None, spec)
    with dl, assigned, fetch, upsert as ups, total as tot, score_one:
        result = await core.grade_submission(_student(), _run_submission())

    assert result.score == 10
    assert ups.await_args.args[2:] == ("q1", 10)
    tot.assert_awaited()


async def test_a_run_that_raised_still_counts_as_interaction():
    spec = _score_spec(which_to_grade="first_answer", how_to_score="interact")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(None, spec)
    with dl, assigned, fetch, upsert as ups, total, score_one:
        await core.grade_submission(
            _student(), _run_submission("ac_error", "NameError: x")
        )

    ups.assert_awaited()


async def test_a_run_does_not_score_a_question_graded_on_correctness():
    # The unit test result arrives afterwards as its own event. Scoring the run
    # would store a 0 first, and first_answer would then keep it.
    spec = _score_spec(which_to_grade="first_answer", how_to_score="pct_correct")
    dl, assigned, fetch, upsert, total, score_one = _patch_scoring(None, spec)
    with dl, assigned, fetch, upsert as ups, total as tot, score_one:
        await core.grade_submission(_student(), _run_submission())

    ups.assert_not_called()
    tot.assert_not_called()
