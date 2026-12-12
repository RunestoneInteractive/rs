import asyncio
import re
import inspect
from datetime import datetime
from typing import Dict, Iterable, List, Literal, Optional, Set, Tuple
from sqlalchemy import select, and_, or_, func, asc, desc, not_, update, delete
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError

from ..models import (
    Assignment,
    AssignmentQuestion,
    AssignmentQuestionValidator,
    Chapter,
    ChapterValidator,
    Competency,
    Courses,
    Question,
    QuestionGrade,
    QuestionGradeValidator,
    QuestionValidator,
    SelectedQuestion,
    SubChapter,
    SubChapterValidator,
    Useinfo,
    UserExperiment,
    UserExperimentValidator,
    runestone_component_dict,
)
from ..async_session import async_session
from rsptx.validation import schemas
from asyncpg.exceptions import UniqueViolationError
from rsptx.logging import rslogger
from rsptx.response_helpers.core import canonical_utcnow


async def fetch_question(
    name: str, basecourse: Optional[str] = None, assignment: Optional[str] = None
) -> QuestionValidator:
    """
    Fetch a single matching question row from the database that matches
    the name (div_id) of the question.  If the base course is provided
    make sure the question comes from that basecourse. basecourse,name pairs
    are guaranteed to be unique in the questions table

    More and more questions have globally unique names in the runestone
    database and that is definitely a direction to keep pushing.  But
    it is possible that there are duplicates but we are not going to
    worry about that we are just going to return the first one we find.

    :param name: str, the name (div_id) of the question
    :param basecourse: str, the base course (optional)
    :param assignment: str, the assignment (optional)
    :return: QuestionValidator, the QuestionValidator object
    """
    where_clause = Question.name == name
    if basecourse:
        where_clause = where_clause & (Question.base_course == basecourse)

    query = select(Question).where(where_clause)

    async with async_session() as session:
        res = await session.execute(query)
        rslogger.debug(f"{res=}")
        return QuestionValidator.from_orm(res.scalars().first())


async def fetch_questions_by_name(
    names: Iterable[str], basecourse: Optional[str] = None
) -> Dict[str, QuestionValidator]:
    """
    Fetch several questions at once, keyed by their name (div_id).

    Callers that have a list of div_ids -- the grader resolving a page full of
    ``selectquestion`` wrappers, for instance -- would otherwise issue one
    query per question.

    ``(base_course, name)`` is the unique pair, so a name can in principle
    appear in more than one book; when ``basecourse`` is given a row from that
    book wins, otherwise the first row found is used.

    :param names: the question names (div_ids) to look up
    :param basecourse: str, the base course to prefer (optional)
    :return: a mapping of question name to QuestionValidator
    """
    wanted = [n for n in set(names) if n]
    if not wanted:
        return {}

    query = select(Question).where(Question.name.in_(wanted))
    async with async_session() as session:
        res = await session.execute(query)
        found: Dict[str, QuestionValidator] = {}
        for q in res.scalars():
            if q.name in found and (
                not basecourse or found[q.name].base_course == basecourse
            ):
                continue
            found[q.name] = QuestionValidator.from_orm(q)
        return found


async def fetch_question_by_id(question_id: int) -> Optional[QuestionValidator]:
    """
    Fetch a single question row by its primary key ``id``.

    Useful for authorization checks where the caller supplies a question id and
    we need to confirm which base course the existing row belongs to.

    :param question_id: int, the primary key of the question
    :return: QuestionValidator if a matching row exists, otherwise None
    """
    query = select(Question).where(Question.id == question_id)

    async with async_session() as session:
        res = await session.execute(query)
        row = res.scalars().first()
        if row is None:
            return None
        return QuestionValidator.from_orm(row)


async def fetch_flagged_questions(base_course: str) -> List[QuestionValidator]:
    """
    Fetch every question in a base course that a reader has flagged for
    editorial review.  Used by the editorial page (``manage_exercises``).

    :param base_course: str, the base course to search
    :return: List[QuestionValidator], the flagged questions ordered by chapter
    """
    query = (
        select(Question)
        .where(
            (Question.base_course == base_course)
            & (Question.review_flag == True)  # noqa: E712
        )
        .order_by(Question.chapter, Question.name)
    )

    async with async_session() as session:
        res = await session.execute(query)
        return [QuestionValidator.from_orm(x) for x in res.scalars().fetchall()]


async def fetch_assigned_question_ids(question_ids: Iterable[int]) -> Set[int]:
    """Return the question ids that are referenced by at least one assignment."""
    ids = set(question_ids)
    if not ids:
        return set()

    query = select(AssignmentQuestion.question_id).where(
        AssignmentQuestion.question_id.in_(ids)
    )
    async with async_session() as session:
        res = await session.execute(query)
        return set(res.scalars().all())


# Every instructor-facing exercise search hangs this on its where clause.
# Retired exercises stay readable by name/id -- the courses that already assign
# them keep working -- they simply stop being discoverable in new assignments.
NOT_RETIRED = Question.retired_on.is_(None)


async def retire_question_by_name(
    name: str, base_course: str, retired_by: Optional[str] = None
) -> int:
    """
    Retire a question: take it out of the searchable exercise pool without
    removing the row. ``(base_course, name)`` is unique, so at most one row is
    touched.

    Retiring is idempotent -- a question already retired keeps its original
    ``retired_on`` and ``retired_by``, so the purge grace period is measured
    from the first editorial decision rather than being reset by a second
    click.

    The review flag is cleared in the same statement, and on every call: an
    instructor whose course still assigns a retired question can flag it
    again, and retiring it a second time has to take it back off the review
    list. Doing it here rather than through ``update_question`` keeps it
    atomic, and ``update_question`` deliberately leaves the retirement columns
    alone.

    :param name: str, the name (div_id) of the question
    :param base_course: str, the base course the question belongs to
    :param retired_by: Optional[str], username of the editor making the call
    :return: int, the number of rows matched (0 if there is no such question)
    """
    stmt = (
        update(Question)
        .where((Question.name == name) & (Question.base_course == base_course))
        .values(
            retired_on=func.coalesce(Question.retired_on, canonical_utcnow()),
            retired_by=func.coalesce(Question.retired_by, retired_by),
            review_flag=False,
        )
    )

    async with async_session.begin() as session:
        res = await session.execute(stmt)
        return res.rowcount


async def unretire_question_by_name(name: str, base_course: str) -> int:
    """
    Put a retired question back into circulation.

    :param name: str, the name (div_id) of the question
    :param base_course: str, the base course the question belongs to
    :return: int, the number of rows restored
    """
    stmt = (
        update(Question)
        .where((Question.name == name) & (Question.base_course == base_course))
        .values(retired_on=None, retired_by=None)
    )

    async with async_session.begin() as session:
        res = await session.execute(stmt)
        return res.rowcount


async def delete_question_by_name(name: str, base_course: str) -> int:
    """
    Delete an unassigned question identified by its name (div_id) within a base
    course. ``(base_course, name)`` is unique, so at most one row is removed.

    A question that any assignment references is left alone (0 is returned):
    ``assignment_questions`` references ``questions.id`` with ``ON DELETE
    CASCADE``, so deleting it would pull the exercise out of every course that
    assigns it. Use :func:`retire_question_by_name` for those.

    :param name: str, the name (div_id) of the question
    :param base_course: str, the base course the question belongs to
    :return: int, the number of rows deleted
    """
    assigned = (
        select(AssignmentQuestion.id)
        .where(AssignmentQuestion.question_id == Question.id)
        .exists()
    )
    stmt = delete(Question).where(
        (Question.name == name) & (Question.base_course == base_course) & ~assigned
    )

    async with async_session.begin() as session:
        res = await session.execute(stmt)
        return res.rowcount


async def fetch_retired_questions(
    retired_before: datetime, base_course: Optional[str] = None
) -> List[QuestionValidator]:
    """
    Fetch every question retired on or before ``retired_before``.

    The purge script uses this to build its candidate list: a question has to
    have been out of circulation for the full grace period before it is even
    considered for deletion.

    :param retired_before: datetime, the newest ``retired_on`` to include
    :param base_course: Optional[str], restrict to a single base course
    :return: List[QuestionValidator], oldest retirement first
    """
    query = (
        select(Question)
        .where(
            Question.retired_on.isnot(None) & (Question.retired_on <= retired_before)
        )
        .order_by(Question.retired_on, Question.base_course, Question.name)
    )
    if base_course:
        query = query.where(Question.base_course == base_course)

    async with async_session() as session:
        res = await session.execute(query)
        return [QuestionValidator.from_orm(q) for q in res.scalars().fetchall()]


# The reasons a retired question is still worth keeping. The purge script prints
# these verbatim, so they read as explanations rather than as codes.
IN_USE_FROM_SOURCE = "still in the book source"
IN_USE_ASSIGNED = "assigned in an active course"
IN_USE_ACTIVITY = "recent student activity"
IN_USE_ANSWERS = "recent graded answers"


async def find_questions_in_use(
    question_ids: List[int], active_since: datetime
) -> Dict[int, List[str]]:
    """
    Work out which of ``question_ids`` are still in use, and why.

    Four independent signals, matching the four ways an exercise can still
    matter to somebody:

    * ``from_source`` -- the exercise is still compiled into the book, so a
      rebuild would simply recreate the row.
    * an ``assignment_questions`` row belonging to a course whose term started
      on or after ``active_since``.
    * a ``useinfo`` row for the question's ``div_id`` since ``active_since``.
      This catches reading-page exercises that were never formally assigned.
    * a row in any registered answer table since ``active_since``. Narrower
      than ``useinfo``, but it points at real graded work.

    Every check is batched over the whole candidate list rather than run per
    question -- ``useinfo`` in particular is far too large to probe one row at
    a time.

    :param question_ids: List[int], the candidate question ids
    :param active_since: datetime, the start of the "still in use" window
    :return: Dict[int, List[str]], candidate id -> reasons it is in use.
        A question with no reasons is absent from the dict.
    """
    if not question_ids:
        return {}

    in_use: Dict[int, List[str]] = {}

    def mark(ids, reason: str) -> None:
        for qid in ids:
            in_use.setdefault(qid, []).append(reason)

    async with async_session() as session:
        # div_id is the join key for useinfo and the answer tables, which store
        # the question's name rather than its id.
        name_rows = await session.execute(
            select(Question.id, Question.name, Question.from_source).where(
                Question.id.in_(question_ids)
            )
        )
        ids_by_name: Dict[str, Set[int]] = {}
        from_source_ids = []
        for qid, name, from_source in name_rows:
            ids_by_name.setdefault(name, set()).add(qid)
            if from_source:
                from_source_ids.append(qid)
        mark(from_source_ids, IN_USE_FROM_SOURCE)

        names = list(ids_by_name)

        assigned = await session.execute(
            select(AssignmentQuestion.question_id)
            .join(Assignment, Assignment.id == AssignmentQuestion.assignment_id)
            .join(Courses, Courses.id == Assignment.course)
            .where(
                AssignmentQuestion.question_id.in_(question_ids)
                & (Courses.term_start_date >= active_since.date())
            )
            .distinct()
        )
        mark(assigned.scalars().fetchall(), IN_USE_ASSIGNED)

        active_names = await session.execute(
            select(Useinfo.div_id)
            .where(Useinfo.div_id.in_(names) & (Useinfo.timestamp >= active_since))
            .distinct()
        )
        for name in active_names.scalars().fetchall():
            mark(ids_by_name.get(name, ()), IN_USE_ACTIVITY)

        # runestone_component_dict is the registry every @register_answer_table
        # model joins; iterating it means a new question type's answers are
        # honoured here without anyone remembering to update this list.
        answered_names: Set[str] = set()
        for component in runestone_component_dict.values():
            model = component.model
            rows = await session.execute(
                select(model.div_id)
                .where(model.div_id.in_(names) & (model.timestamp >= active_since))
                .distinct()
            )
            answered_names.update(rows.scalars().fetchall())
        for name in answered_names:
            mark(ids_by_name.get(name, ()), IN_USE_ANSWERS)

    return in_use


async def delete_questions_by_id(question_ids: List[int]) -> int:
    """
    Delete questions by primary key. Used by the purge script once
    :func:`find_questions_in_use` has cleared them.

    .. warning::
       Unlike :func:`delete_question_by_name` this does not skip assigned
       questions. ``assignment_questions``, ``question_tags`` and
       ``competency`` all reference ``questions.id`` with ``ON DELETE
       CASCADE``, so the exercise is removed from every assignment that
       still lists it.

    :param question_ids: List[int], the questions to remove
    :return: int, the number of rows deleted
    """
    if not question_ids:
        return 0

    stmt = delete(Question).where(Question.id.in_(question_ids))
    async with async_session.begin() as session:
        res = await session.execute(stmt)
        return res.rowcount


async def count_matching_questions(name: str) -> int:
    """
    Count the number of Question entries that match the given name.

    :param name: str, the name (div_id) of the question
    :return: int, the number of matching questions
    """
    query = select(func.count(Question.name)).where(Question.name == name)

    async with async_session() as session:
        res = await session.execute(query)
        return res.scalars().first()


auto_gradable_q = [
    "clickablearea",
    "mchoice",
    "parsonsprob",
    "dragndrop",
    "fillintheblank",
    "lp",
]


async def fetch_matching_questions(request_data: schemas.SelectQRequest) -> List[str]:
    """
    Return a list of question names (div_ids) that match the criteria
    for a particular question. This is used by select questions and in
    particular `get_question_source`
    """
    if request_data.questions:
        questionlist = request_data.questions.split(",")
        questionlist = [q.strip() for q in questionlist]
    elif request_data.proficiency:
        prof = request_data.proficiency.strip()
        rslogger.debug(prof)
        where_clause = (Competency.competency == prof) & (
            Competency.question == Question.id
        )
        if request_data.primary:
            where_clause = where_clause & (Competency.is_primary == True)  # noqa E712
        if request_data.min_difficulty:
            where_clause = where_clause & (
                Question.difficulty >= float(request_data.min_difficulty)
            )
        if request_data.max_difficulty:
            where_clause = where_clause & (
                Question.difficulty <= float(request_data.max_difficulty)
            )
        if request_data.autogradable:
            where_clause = where_clause & (
                (Question.autograde == "unittest")
                | Question.question_type.in_(auto_gradable_q)
            )
        if request_data.limitBaseCourse:
            where_clause = where_clause & (
                Question.base_course == request_data.limitBaseCourse
            )
        query = select(Question.name).where(where_clause)

        async with async_session() as session:
            res = await session.execute(query)
            rslogger.debug(f"{res=}")
            questionlist = []
            for row in res:
                questionlist.append(row[0])

    return questionlist


async def fetch_questions_by_search_criteria(
    criteria: schemas.SearchSpecification,
) -> List[QuestionValidator]:
    """
    Fetch a list of questions that match the search criteria
    regular expression matches are case insensitive

    :param search: str, the search string
    :return: List[QuestionValidator], a list of QuestionValidator objects
    """
    where_criteria = []
    if criteria.source_regex:
        where_criteria.append(
            or_(
                Question.question.regexp_match(criteria.source_regex, flags="i"),
                Question.htmlsrc.regexp_match(criteria.source_regex, flags="i"),
                Question.topic.regexp_match(criteria.source_regex, flags="i"),
                Question.name.regexp_match(criteria.source_regex, flags="i"),
                Question.qnumber.regexp_match(criteria.source_regex, flags="i"),
            )
        )

    if criteria.question_type:
        where_criteria.append(Question.question_type == criteria.question_type)

    if criteria.author:
        where_criteria.append(Question.author.regexp_match(criteria.author, flags="i"))

    if criteria.base_course:
        where_criteria.append(Question.base_course == criteria.base_course)

    if len(where_criteria) == 0:
        raise ValueError("No search criteria provided")

    # todo: add support for tags
    query = select(Question).where(and_(NOT_RETIRED, *where_criteria))
    rslogger.debug(f"{query=}")
    async with async_session() as session:
        res = await session.execute(query)
        rslogger.debug(f"{res=}")
        return [QuestionValidator.from_orm(q) for q in res.scalars().fetchall()]


async def search_exercises(
    criteria: schemas.ExercisesSearchRequest,
    owner: str,
) -> dict:
    """
    Smart search for exercises with pagination, filtering, and sorting.

    :param criteria: Search parameters including filters, pagination, and sorting
    :return: Dictionary with search results and pagination metadata
    """
    # Base query
    query = select(Question).where((Question.question_type != "page") & NOT_RETIRED)

    # If base_course is provided, filter by base_course
    if criteria.base_course:
        query = query.where(Question.base_course == criteria.base_course)

    # If assignment_id is provided, exclude already attached exercises
    if criteria.assignment_id is not None:
        assigned_questions = (
            select(AssignmentQuestion.question_id)
            .where(AssignmentQuestion.assignment_id == criteria.assignment_id)
            .scalar_subquery()
        )
        query = query.where(
            and_(
                Question.id.not_in(assigned_questions),
                (
                    or_(
                        Question.is_private == False,  # noqa: E712
                        Question.owner == owner,  # noqa: E712
                    )
                ),
            )
        )

    # Process filters
    if criteria.filters:
        for field, filter_data in criteria.filters.items():
            if not filter_data:
                continue

            if not hasattr(filter_data, "get"):
                continue
            # Get filter value and mode
            filter_value = filter_data.get("value")
            filter_mode = filter_data.get("matchMode", "contains")

            # Skip empty filter values
            if filter_value is None or filter_value == "":
                continue

            # Process global search (search in multiple fields)
            if field == "global":
                search_fields = ["name", "author", "topic", "tags", "htmlsrc"]

                search_terms = filter_value.strip().split()

                if search_terms:
                    and_conditions = []

                    for term in search_terms:
                        term_or_conditions = [
                            getattr(Question, search_field).ilike(f"%{term}%")
                            for search_field in search_fields
                            if hasattr(Question, search_field)
                        ]

                        if term_or_conditions:
                            and_conditions.append(or_(*term_or_conditions))

                    if and_conditions:
                        query = query.where(and_(*and_conditions))

            # Process specific field filters
            elif hasattr(Question, field):
                column = getattr(Question, field)

                if filter_value is not None:
                    if filter_mode == "contains":
                        query = query.where(column.ilike(f"%{filter_value}%"))
                    elif filter_mode == "equals":
                        query = query.where(column == filter_value)
                    elif filter_mode == "startsWith":
                        query = query.where(column.ilike(f"{filter_value}%"))
                    elif filter_mode == "endsWith":
                        query = query.where(column.ilike(f"%{filter_value}"))
                    elif filter_mode == "notContains":
                        query = query.where(not_(column.ilike(f"%{filter_value}%")))
                    elif filter_mode == "notEquals":
                        query = query.where(column != filter_value)
                    elif (
                        filter_mode == "in"
                        and isinstance(filter_value, list)
                        and len(filter_value) > 0
                    ):
                        query = query.where(column.in_(filter_value))

    # Apply sorting
    if criteria.sorting and criteria.sorting.get("field"):
        field = criteria.sorting["field"]
        order = criteria.sorting.get("order", 1)  # 1 for ascending, -1 for descending

        if hasattr(Question, field):
            column = getattr(Question, field)
            query = query.order_by(asc(column) if order == 1 else desc(column))

    # Count total results (before pagination)
    count_query = select(func.count()).select_from(query.subquery())

    # Apply pagination
    query = query.offset(criteria.page * criteria.limit).limit(criteria.limit)

    # Execute queries
    async with async_session() as session:
        total_count = (await session.execute(count_query)).scalar()
        result = await session.execute(query)
        exercises = [
            QuestionValidator.from_orm(row) for row in result.scalars().fetchall()
        ]

        return {
            "exercises": exercises,
            "pagination": {
                "total": total_count,
                "page": criteria.page,
                "limit": criteria.limit,
                "pages": (total_count + criteria.limit - 1) // criteria.limit,
            },
        }


async def fetch_assignment_question(
    assignment_name: str, question_name: str
) -> AssignmentQuestionValidator:
    """
    Retrieve the AssignmentQuestion entry for the given assignment_name and question_name.

    :param assignment_name: str, the name of the assignment
    :param question_name: str, the name (div_id) of the question
    :return: AssignmentQuestionValidator, the AssignmentQuestionValidator object
    """
    query = select(AssignmentQuestion).where(
        (Assignment.name == assignment_name)
        & (Assignment.id == AssignmentQuestion.assignment_id)
        & (AssignmentQuestion.question_id == Question.id)
        & (Question.name == question_name)
    )

    async with async_session() as session:
        res = await session.execute(query)
        rslogger.debug(f"{res=}")
        return AssignmentQuestionValidator.from_orm(res.scalars().first())


async def fetch_assignment_questions(
    assignment_id: int,
) -> List[Tuple[Question, AssignmentQuestion, Chapter, SubChapter]]:
    """
    Retrieve the AssignmentQuestion entry for the given assignment_name and question_name.

    :param assignment_name: str, the name of the assignment
    :param question_name: str, the name (div_id) of the question
    :return: AssignmentQuestionValidator, AssignmentQuestionValidator, ChapterValidator, SubChapterValidator

    Chapter and SubChapter are outer joined on purpose. A question whose
    chapter/subchapter labels do not resolve in the toc tables -- an exercise
    copied from another book, or one filed under a chapter the book no longer
    has -- is still part of the assignment, and inner joins would silently drop
    it from every view built on this query. Callers must treat row.Chapter and
    row.SubChapter as optional.
    """
    query = (
        select(Question, AssignmentQuestion, Chapter, SubChapter)
        .join(Question, AssignmentQuestion.question_id == Question.id)
        .outerjoin(
            Chapter,
            (Question.chapter == Chapter.chapter_label)
            & (Question.base_course == Chapter.course_id),
        )
        .outerjoin(
            SubChapter,
            (Question.subchapter == SubChapter.sub_chapter_label)
            & (SubChapter.chapter_id == Chapter.id),
        )
        .where(AssignmentQuestion.assignment_id == assignment_id)
        # id breaks ties so questions sharing a priority keep creation order
        .order_by(AssignmentQuestion.sorting_priority, AssignmentQuestion.id)
    )

    async with async_session() as session:
        res = await session.execute(query)
        rslogger.debug(f"{res=}")
        # we cannot return res.scalars() because we want both objects in the row.
        # and the scalars() method onnly returns the first object in the row.
        return res


async def fetch_question_count_per_subchapter(
    course_name: str,
) -> Dict[Dict[str, str], int]:
    """
    Return a dictionary of subchapter_id: count of questions in that subchapter
    """
    query = (
        select(
            Question.chapter,
            Question.subchapter,
            func.count(Question.id).label("question_count"),
        )
        .where(
            and_(
                Question.base_course == course_name,
                Question.from_source == True,  # noqa 711
                or_(
                    Question.optional == False,  # noqa 711
                    Question.optional == None,  # noqa 711
                ),
            )
        )
        .group_by(Question.chapter, Question.subchapter)
    )

    async with async_session() as session:
        res = await session.execute(query)
        rslogger.debug(f"{res=}")

    resd = {}
    for row in res:
        if row[0] not in resd:
            resd[row[0]] = {}
        resd[row[0]][row[1]] = row[2]
    return resd


async def fetch_question_grades_for(
    sid: str, course_name: str, qids: Iterable[str]
) -> Dict[str, QuestionGradeValidator]:
    """
    Retrieve a student's QuestionGrade entries for several questions at once.

    :param sid: str, the student id
    :param course_name: str, the course name
    :param qids: the question ids (div_ids)
    :return: a dict mapping div_id to its QuestionGradeValidator; questions
        with no grade are absent
    """
    qids = list(qids)
    if not qids:
        return {}
    query = select(QuestionGrade).where(
        (QuestionGrade.sid == sid)
        & (QuestionGrade.course_name == course_name)
        & (QuestionGrade.div_id.in_(qids))
    )
    async with async_session() as session:
        res = await session.execute(query)
        return {
            row.div_id: QuestionGradeValidator.from_orm(row) for row in res.scalars()
        }


async def fetch_question_grade(sid: str, course_name: str, qid: str):
    """
    Retrieve the QuestionGrade entry for the given sid, course_name, and qid.

    :param sid: str, the student id
    :param course_name: str, the course name
    :param qid: str, the question id (div_id)
    :return: QuestionGradeValidator, the QuestionGradeValidator object
    """
    query = (
        select(QuestionGrade)
        .where(
            (QuestionGrade.sid == sid)
            & (QuestionGrade.course_name == course_name)
            & (QuestionGrade.div_id == qid)
        )
        .order_by(
            QuestionGrade.id.desc(),
        )
    )
    async with async_session() as session:
        res = await session.execute(query)
        return QuestionGradeValidator.from_orm(res.scalars().one_or_none())


async def fetch_assignment_release_for_div_id(course_id: int, div_id: str):
    """
    For the assignment question matching ``div_id`` in the given course, return a row
    with the assignment's ``released`` flag and the question's ``points``.

    :param course_id: int, the id of the course
    :param div_id: str, the question name (div_id)
    :return: a Row with ``released`` and ``points``, or ``None`` if the question is not
        part of any assignment in the course.

    Used by the activecode "grade report" popup (see the assignment server's
    ``getassignmentgrade`` endpoint).
    """
    query = (
        select(Assignment.released, AssignmentQuestion.points)
        .where(
            (Assignment.course == course_id)
            & (AssignmentQuestion.assignment_id == Assignment.id)
            & (AssignmentQuestion.question_id == Question.id)
            & (Question.name == div_id)
        )
        .order_by(Assignment.id)
    )
    async with async_session() as session:
        res = await session.execute(query)
        return res.first()


async def create_question_grade_entry(
    sid: str, course_name: str, qid: str, grade: int
) -> QuestionGradeValidator:
    """
    Create a new QuestionGrade entry with the given sid, course_name, qid, and grade.
    """
    new_qg = QuestionGrade(
        sid=sid,
        course_name=course_name,
        div_id=qid,
        score=grade,
        comment="autograded",
    )
    try:
        async with async_session.begin() as session:
            session.add(new_qg)
    except (IntegrityError, UniqueViolationError) as e:
        # get the name of the function that called me
        caller = inspect.stack()[1].function
        rslogger.error(f"IntegrityError: {e} id = {new_qg.id} called from {caller}")
        return None
    return QuestionGradeValidator.from_orm(new_qg)


#: Comments meaning the autograder, not a person, set the score; a blank
#: comment counts too. Mirrors ``rsptx.grading_helpers.comments`` (importing it
#: here would be circular), and test_question.py checks that the two agree.
AUTOGRADER_COMMENTS = ("autograded", "ungraded")

#: How an autograded score meets a row that is already there:
#: ``first`` keeps the existing score, ``last`` replaces it, and ``best``
#: replaces it only when the new score is higher, or the old one is above
#: ``max_score``.
GradePolicy = Literal["first", "last", "best"]


async def upsert_question_grade_entry(
    sid: str,
    course_name: str,
    qid: str,
    grade: float,
    policy: GradePolicy,
    max_score: Optional[float] = None,
) -> Tuple[Optional[QuestionGradeValidator], bool]:
    """
    Store an autograded score for (sid, course_name, qid) in one statement.

    The grader used to look the row up and then insert or update it. Two
    submissions arriving together both found no row, both inserted, and the
    second failed on the unique index and lost its score. ``INSERT ... ON
    CONFLICT`` makes the decision inside the database, so concurrent saves
    cannot collide.

    A row a person graded by hand is never overwritten, whatever the policy.

    The conflict target is the column list rather than an index name, because
    production's unique index (``user_divid_course_idx``) is not named the way
    ``models.py`` names it (``question_grades_key``).

    :return: ``(row, written)``: the row as it stands after the statement, and
        whether this call wrote it. When ``written`` is False the row holds
        the score that won: the first answer, a better answer, or a hand grade.
    """
    stmt = pg_insert(QuestionGrade).values(
        sid=sid,
        course_name=course_name,
        div_id=qid,
        score=grade,
        comment="autograded",
    )
    key = [QuestionGrade.sid, QuestionGrade.course_name, QuestionGrade.div_id]
    if policy == "first":
        stmt = stmt.on_conflict_do_nothing(index_elements=key)
    else:
        autograded = func.coalesce(
            func.lower(func.trim(QuestionGrade.comment)), ""
        ).in_(("",) + AUTOGRADER_COMMENTS)
        allowed = autograded
        if policy == "best":
            improves = or_(
                QuestionGrade.score.is_(None),
                QuestionGrade.score < stmt.excluded.score,
            )
            if max_score is not None:
                # A stale score above this assignment's maximum is replaced,
                # not kept as the best; see grade_submission.
                improves = or_(improves, QuestionGrade.score > max_score)
            allowed = and_(autograded, improves)
        stmt = stmt.on_conflict_do_update(
            index_elements=key,
            set_={"score": stmt.excluded.score, "comment": stmt.excluded.comment},
            where=allowed,
        )
    stmt = stmt.returning(QuestionGrade)

    async with async_session.begin() as session:
        res = await session.execute(stmt)
        row = res.scalars().one_or_none()
        if row is not None:
            return QuestionGradeValidator.from_orm(row), True
        res = await session.execute(
            select(QuestionGrade).where(
                (QuestionGrade.sid == sid)
                & (QuestionGrade.course_name == course_name)
                & (QuestionGrade.div_id == qid)
            )
        )
        return QuestionGradeValidator.from_orm(res.scalars().one_or_none()), False


async def update_question_grade_entry(
    sid: str, course_name: str, qid: str, grade: int, qge_id: Optional[int] = None
) -> QuestionGradeValidator:
    """
    Create a new QuestionGrade entry with the given sid, course_name, qid, and grade.
    """
    new_qg = QuestionGrade(
        sid=sid,
        course_name=course_name,
        div_id=qid,
        score=grade,
        comment="autograded",
    )
    if qge_id is not None:
        new_qg.id = qge_id

    async with async_session.begin() as session:
        await session.merge(new_qg)
    return QuestionGradeValidator.from_orm(new_qg)


async def fetch_user_experiment(sid: str, ab_name: str) -> int:
    """
    When a question is part of an AB experiement (ab_name) get the experiment
    group for a particular student (sid).  The group number will have
    been randomly assigned by the initial question selection.

    This number indicates whether the student will see the 1st or 2nd
    question in the question list.

    :param sid: str, the student id
    :param ab_name: str, the name of the AB experiment
    :return: int, the experiment group number
    """
    query = (
        select(UserExperiment.exp_group)
        .where((UserExperiment.sid == sid) & (UserExperiment.experiment_id == ab_name))
        .order_by(UserExperiment.id)
    )
    async with async_session() as session:
        res = await session.execute(query)
        r = res.scalars().first()
        rslogger.debug(f"{r=}")
        return r


async def create_user_experiment_entry(
    sid: str, ab: str, group: int
) -> UserExperimentValidator:
    """
    Create a new UserExperiment entry with the given sid, ab, and group.

    :param sid: str, the student id
    :param ab: str, the name of the AB experiment
    :param group: int, the experiment group number
    :return: UserExperimentValidator, the UserExperimentValidator object
    """
    new_ue = UserExperiment(sid=sid, exp_group=group, experiment_id=ab)
    async with async_session.begin() as session:
        session.add(new_ue)
    return UserExperimentValidator.from_orm(new_ue)


async def delete_user_experiment_entries(ab: str) -> None:
    """
    Delete all UserExperiment entries for the given AB experiment so the
    experiment can be re-run with fresh group assignments.

    :param ab: str, the name of the AB experiment
    """
    stmt = delete(UserExperiment).where(UserExperiment.experiment_id == ab)
    async with async_session.begin() as session:
        await session.execute(stmt)


async def replace_user_experiment_entries(
    ab: str, assignments: List[Tuple[str, int]]
) -> None:
    """
    Replace all UserExperiment entries for the given AB experiment in a single
    call. It will delete any existing assignments then insert the new ones. This
    keeps re-running the experiment fast and atomic for larger courses.

    :param ab: str, the name of the AB experiment
    :param assignments: list of (sid, group) tuples to insert
    """
    stmt = delete(UserExperiment).where(UserExperiment.experiment_id == ab)
    async with async_session.begin() as session:
        await session.execute(stmt)
        session.add_all(
            [
                UserExperiment(sid=sid, exp_group=group, experiment_id=ab)
                for sid, group in assignments
            ]
        )


async def fetch_user_experiment_sids(ab: str) -> Set[str]:
    """
    Return the sids that have a condition recorded for the given AB experiment.

    :param ab: str, the name of the AB experiment
    :return: set of sids
    """
    query = select(UserExperiment.sid).where(UserExperiment.experiment_id == ab)
    async with async_session() as session:
        res = await session.execute(query)
        return set(res.scalars().all())


async def fetch_viewed_questions(sid: str, questionlist: List[str]) -> List[str]:
    """
    Retrieve a list of questions from the given questionlist that a student (sid)
    has viewed before. Used for the selectquestion `get_question_source` to filter
    out questions that a student has seen before. One criteria of a select question
    is to make sure that a student has never seen a question before.

    The best approximation we have for that is that they will have clicked on the
    run button for that question. Of course, they may have seen the question but not
    run it, but this is the best we can do.

    :param sid: str, the student id
    :param questionlist: List[str], a list of question ids (div_id)
    :return: List[str], a list of question ids from the given questionlist that the
             student has viewed before
    """
    query = select(Useinfo).where(
        (Useinfo.sid == sid) & (Useinfo.div_id.in_(questionlist))
    )
    async with async_session() as session:
        res = await session.execute(query)
        rslogger.debug(f"{res=}")
        rlist = [row.div_id for row in res]
    return rlist


async def fetch_previous_selections(sid) -> List[str]:
    """
    Retrieve a list of selected question ids for the given student id (sid).

    :param sid: str, the student id
    :return: List[str], a list of selected question ids
    """
    query = select(SelectedQuestion).where(SelectedQuestion.sid == sid)
    async with async_session() as session:
        res = await session.execute(query)
        rslogger.debug(f"{res=}")
        return [row.selected_id for row in res.scalars().fetchall()]


# write a function that takes a QuestionValidator as a parameter and inserts a new Question into the database
async def create_question(question: QuestionValidator) -> QuestionValidator:
    """Add a row to the ``question`` table.

    :param question: A question object
    :type question: QuestionValidator
    :return: A representation of the row inserted.
    :rtype: QuestionValidator
    """
    async with async_session.begin() as session:
        new_question = Question(**question.dict())
        session.add(new_question)
    return QuestionValidator.from_orm(new_question)


async def update_question(question: QuestionValidator) -> QuestionValidator:
    """Update a row in the ``question`` table.

    Every column is written from ``question`` except ``retired_on`` and
    ``retired_by``. Callers build the validator from a request or from a row
    they read a moment ago, so writing those two would let an ordinary edit
    put a retired exercise back into search. Retirement changes only through
    :func:`retire_question_by_name` and :func:`unretire_question_by_name`.

    :param question: A question object
    :type question: QuestionValidator
    :return: A representation of the row updated.
    :rtype: QuestionValidator
    """
    values = question.dict(exclude={"retired_on", "retired_by"})
    async with async_session.begin() as session:
        stmt = update(Question).where(Question.id == question.id).values(**values)
        await session.execute(stmt)
    return question


def _natural_sort_key(value: Optional[str]) -> List[Tuple[int, object]]:
    """Key for natural ordering of exercise numbers like "Q3.10.1" or "Exercise 3.1.2".

    Splits the string into alternating text/number chunks so numeric runs compare
    numerically instead of character-by-character (e.g. "3.2.1" sorts before "3.10.1",
    where a plain string sort would put "3.10.1" first). Each chunk is tagged with a
    type flag so chunks of different types never get compared directly, which would
    otherwise raise a TypeError.
    """
    if not value:
        return [(1, "")]
    return [
        (0, int(chunk)) if chunk.isdigit() else (1, chunk.lower())
        for chunk in re.split(r"(\d+)", value)
        if chunk
    ]


async def fetch_questions_for_chapter_subchapter(
    base_course: str,
    skipreading: bool = False,
    from_source_only: bool = True,
    pages_only: bool = False,
    owner: Optional[str] = None,
) -> List[dict]:
    """
    Fetch all questions for a given base course, where the skipreading and from_source
    flags are set to the given values.

    :param base_course: str, the base course
    :param skipreading: bool, whether to skip questions/sections marked as "skipreading" Usually
       these sections are the Exercises sections at the end of chapters.
    :param from_source_only: bool, whether the question is from the source, if this is True
       then instructor contributed questions will not be included in the result.
    :param pages_only: bool, whether to include only pages for reading assignment creation.
    :return: List[dict], a list of questions in a hierarchical json structure
    """
    if skipreading:
        skipr_clause = SubChapter.skipreading == True  # noqa: E712
    else:
        skipr_clause = True
    if from_source_only:
        froms_clause = Question.from_source == True  # noqa: E712
    else:
        froms_clause = True
    if pages_only:
        page_clause = Question.question_type == "page"
    else:
        page_clause = True
    query = (
        select(Question, Chapter, SubChapter)
        .join(
            Chapter,
            and_(
                Question.chapter == Chapter.chapter_label,
                Question.base_course == Chapter.course_id,
            ),
        )
        .join(
            SubChapter,
            and_(
                SubChapter.chapter_id == Chapter.id,
                Question.subchapter == SubChapter.sub_chapter_label,
            ),
        )
        .where(
            and_(
                Chapter.course_id == base_course,
                (
                    or_(
                        Question.owner == owner,
                        # Web2PyBoolean binds False as 'F'. Comparing to the
                        # string "F" binds 'T' (it is truthy), which listed
                        # every instructor's private questions.
                        Question.is_private == False,  # noqa: E712
                        Question.is_private == None,  # noqa: E711
                        Question.owner == None,  # noqa: E711
                    )
                ),  # noqa: E712
                NOT_RETIRED,
                skipr_clause,
                froms_clause,
                page_clause,
            )
        )
        .order_by(
            Chapter.chapter_num,
            SubChapter.sub_chapter_num,
            Question.qnumber,
            Question.id,
        )
    )
    rslogger.debug(f"{query=}")
    rslogger.debug(
        f"{base_course=},{skipreading=},{from_source_only=},{pages_only=},{owner=}"
    )
    async with async_session() as session:
        res = (await session.execute(query)).all()
    rslogger.debug(f"{len(res)=}")
    # Building the tree is plain Python over every question in the book, over a
    # second per call on a busy production host, so it runs in a thread. The rows
    # are fully loaded and have no lazy relationships, so it never touches the
    # database.
    return await asyncio.to_thread(_build_tree, res)


def _build_tree(res) -> List[dict]:
    """The chooser query's rows as the hierarchical structure the builder uses.

    Plain dicts, ready for JSON as they are.
    """
    # convert the result to a hierarchical json structure using the chapter and subchapter labels
    questions = {}
    chapters = {}

    for row in res:
        q = QuestionValidator.from_orm(row.Question)
        c = ChapterValidator.from_orm(row.Chapter)
        c.chapter_label = f"{c.chapter_label}"
        sc = SubChapterValidator.from_orm(row.SubChapter)
        sc.sub_chapter_label = f"{sc.sub_chapter_label}"
        if c.chapter_label not in questions:
            questions[c.chapter_label] = {}
        if c.chapter_label not in chapters:
            chapters[c.chapter_label] = {**c.dict(), "sub_chapters": {}}
        if sc.sub_chapter_label not in questions[c.chapter_label]:
            questions[c.chapter_label][sc.sub_chapter_label] = []
        if sc.sub_chapter_label not in chapters[c.chapter_label]["sub_chapters"]:
            chapters[c.chapter_label]["sub_chapters"][sc.sub_chapter_label] = {
                **sc.dict(),
            }
        del q.timestamp  # Does not convert to json
        del q.question
        questions[c.chapter_label][sc.sub_chapter_label].append(q)

    # The SQL query above orders by Question.qnumber as a plain string, which
    # sorts "3.10.1" before "3.2.1". Re-sort each subchapter's questions with a
    # natural sort key so multi-part exercise numbers order the way a human expects.
    for chapter_questions in questions.values():
        for subchapter_questions in chapter_questions.values():
            subchapter_questions.sort(
                key=lambda q: _natural_sort_key(q.qnumber or q.name)
            )

    # Now create the hierarchical json structure where the keys are the chapter and subchapter labels
    # This is the structure that is used by the React TreeTable component
    def find_page_id(chapter, subchapter):
        for q in questions[chapter][subchapter]:
            if q.question_type == "page":
                return q.id
        return None

    chaps = []
    for chapter in questions:
        subs = []
        for subchapter in questions[chapter]:
            subs.append(
                {
                    "key": subchapter,
                    "data": {
                        "title": chapters[chapter]["sub_chapters"][subchapter][
                            "sub_chapter_name"
                        ],
                        "num": chapters[chapter]["sub_chapters"][subchapter][
                            "sub_chapter_num"
                        ],
                        "chapter_num": chapters[chapter]["chapter_num"],
                        "sub_chapter_num": chapters[chapter]["sub_chapters"][
                            subchapter
                        ]["sub_chapter_num"],
                        "chapter": chapter,
                        "subchapter": subchapter,
                        "id": find_page_id(chapter, subchapter),
                        "numQuestions": len(
                            [
                                q
                                for q in questions[chapter][subchapter]
                                if q.optional != True  # noqa: E712
                            ]
                        ),
                    },
                    "children": [
                        {
                            "key": q.name,
                            "data": {
                                **q.dict(),
                                "chapter_num": chapters[chapter]["chapter_num"],
                                "sub_chapter_num": chapters[chapter]["sub_chapters"][
                                    subchapter
                                ]["sub_chapter_num"],
                            },
                        }
                        for q in questions[chapter][subchapter]
                    ],
                }
            )
        chaps.append(
            {
                "key": chapter,
                "data": {
                    "title": chapters[chapter]["chapter_name"],
                    "num": chapters[chapter]["chapter_num"],
                    "chapter_num": chapters[chapter]["chapter_num"],
                },
                "children": subs,
            }
        )

    return chaps


async def validate_question_name_unique(name: str, base_course: str) -> bool:
    """
    Check if a question name is unique within a base course.

    :param name: str, the name of the question
    :param base_course: str, the base course name
    :return: bool, True if the name is unique, False otherwise
    """
    query = select(Question).where(
        (Question.name == name) & (Question.base_course == base_course)
    )

    async with async_session() as session:
        res = await session.execute(query)
        existing_question = res.scalars().first()
        return existing_question is None


async def _resolve_chapter_subchapter(
    session, base_course: str, chapter: str, subchapter: str
) -> Tuple[str, str]:
    """
    Return a (chapter, subchapter) pair that is valid for ``base_course``.

    Labels that already resolve in the chapters/sub_chapters tables are kept
    unchanged, which is the normal case when a question is copied within its own
    book. Labels that do not resolve -- always the case across books, since the
    copy is re-homed to a different base_course -- fall back to the first
    section of the target book. Writing the source book's labels would produce a
    question no toc-joining view can find.

    :param session: the active async session
    :param base_course: str, the base course the question will belong to
    :param chapter: str, the candidate chapter label
    :param subchapter: str, the candidate subchapter label
    :return: Tuple[str, str], a (chapter, subchapter) pair valid for base_course
    """
    toc_query = select(Chapter.chapter_label, SubChapter.sub_chapter_label).join(
        SubChapter, SubChapter.chapter_id == Chapter.id
    )

    existing = await session.execute(
        toc_query.where(
            (Chapter.course_id == base_course)
            & (Chapter.chapter_label == chapter)
            & (SubChapter.sub_chapter_label == subchapter)
        )
    )
    if existing.first() is not None:
        return chapter, subchapter

    fallback = await session.execute(
        toc_query.where(Chapter.course_id == base_course)
        .order_by(Chapter.chapter_num, SubChapter.sub_chapter_num)
        .limit(1)
    )
    row = fallback.first()
    if row is None:
        # No toc at all for this base course -- nothing better to offer.
        return chapter, subchapter

    rslogger.info(
        f"Re-homing copied question from {chapter}/{subchapter} to "
        f"{row[0]}/{row[1]} for base course {base_course}"
    )
    return row[0], row[1]


async def copy_question(
    original_question_id: int,
    new_name: str,
    new_owner: str,
    assignment_id: Optional[int] = None,
    htmlsrc: Optional[str] = None,
    new_base_course: Optional[str] = None,
) -> QuestionValidator:
    """
    Copy a question to create a new one with the same content but different name and owner.

    :param original_question_id: int, the ID of the original question to copy
    :param new_name: str, the name for the new question
    :param new_owner: str, the username of the new owner
    :param assignment_id: Optional[int], the assignment ID if copying to an assignment
    :param htmlsrc: Optional[str], the HTML source to use for the new question (if provided, overrides original)
    :param new_base_course: Optional[str], the base course for the new question (if provided, overrides original)
    :return: QuestionValidator, the newly created question
    """
    async with async_session() as session:
        # Fetch the original question
        original_query = select(Question).where(Question.id == original_question_id)
        result = await session.execute(original_query)
        original_question = result.scalars().first()

        if not original_question:
            raise ValueError(
                f"Original question with ID {original_question_id} not found"
            )

        # Use provided htmlsrc or fall back to original
        question_htmlsrc = htmlsrc if htmlsrc is not None else original_question.htmlsrc

        # Use provided base_course or fall back to original
        question_base_course = (
            new_base_course
            if new_base_course is not None
            else original_question.base_course
        )

        # The copy is re-homed to question_base_course, so its chapter and
        # subchapter must be re-homed with it. Carrying the source book's labels
        # across would hide the copy from every view that joins the toc tables.
        question_chapter, question_subchapter = await _resolve_chapter_subchapter(
            session,
            question_base_course,
            original_question.chapter,
            original_question.subchapter,
        )

        # Create new question with copied data
        new_question = Question(
            base_course=question_base_course,
            name=new_name,
            chapter=question_chapter,
            subchapter=question_subchapter,
            author=new_owner,
            question=original_question.question,
            timestamp=canonical_utcnow(),
            question_type=original_question.question_type,
            is_private=original_question.is_private,
            htmlsrc=question_htmlsrc,
            autograde=original_question.autograde,
            practice=original_question.practice,
            topic=original_question.topic,
            feedback=original_question.feedback,
            from_source=False,
            review_flag=False,
            qnumber=original_question.qnumber,
            optional=original_question.optional,
            description=original_question.description,
            difficulty=original_question.difficulty,
            pct_on_first=original_question.pct_on_first,
            mean_clicks_to_correct=original_question.mean_clicks_to_correct,
            question_json=original_question.question_json,
            owner=new_owner,
            tags=original_question.tags,
        )

        session.add(new_question)
        await session.flush()
        await session.refresh(new_question)

        # If assignment_id is provided, also add the new question to the assignment
        if assignment_id:
            # Try to get the original assignment question for copying settings
            original_aq_query = select(AssignmentQuestion).where(
                (AssignmentQuestion.question_id == original_question_id)
                & (AssignmentQuestion.assignment_id == assignment_id)
            )
            original_aq_result = await session.execute(original_aq_query)
            original_aq = original_aq_result.scalars().first()

            # Get the next sorting priority
            max_priority_query = select(
                func.max(AssignmentQuestion.sorting_priority)
            ).where(AssignmentQuestion.assignment_id == assignment_id)
            max_priority_result = await session.execute(max_priority_query)
            max_priority = max_priority_result.scalar() or 0

            if original_aq:
                # Copy settings from the original assignment question
                new_assignment_question = AssignmentQuestion(
                    assignment_id=assignment_id,
                    question_id=new_question.id,
                    points=original_aq.points,
                    timed=original_aq.timed,
                    autograde=original_aq.autograde,
                    which_to_grade=original_aq.which_to_grade,
                    reading_assignment=original_aq.reading_assignment,
                    sorting_priority=max_priority + 1,
                    activities_required=original_aq.activities_required,
                )
            else:
                # Original question wasn't in this assignment; add with defaults
                new_assignment_question = AssignmentQuestion(
                    assignment_id=assignment_id,
                    question_id=new_question.id,
                    points=1,
                    timed=False,
                    autograde="pct_correct",
                    which_to_grade="best_answer",
                    reading_assignment=False,
                    sorting_priority=max_priority + 1,
                    activities_required=0,
                )
            session.add(new_assignment_question)

        await session.commit()
        return QuestionValidator.from_orm(new_question)
