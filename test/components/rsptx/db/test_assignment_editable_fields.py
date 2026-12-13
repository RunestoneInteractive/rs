"""Tests for the fields an assignment-builder edit may change on a question."""

from rsptx.db.crud.assignment import EDITABLE_QUESTION_FIELDS


def test_saved_question_name_is_not_batch_editable():
    """A saved question's name is its stable identifier."""
    assert "name" not in EDITABLE_QUESTION_FIELDS
    assert "question_json" in EDITABLE_QUESTION_FIELDS
