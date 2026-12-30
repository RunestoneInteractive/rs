"""
analytics.py - Chapter Summary Report endpoints for the admin server.

Ports the subchapoverview endpoint from the old web2py dashboard.py.
Reports are generated as background tasks; results are stored in Redis
so any server in the cluster can serve the polling responses.
"""

import asyncio
import datetime
import json
import uuid
from typing import Optional

import pandas as pd
import redis as redis_lib
from redis import asyncio as aioredis
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Cookie,
    Depends,
    HTTPException,
    Request,
    status,
)
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse

from rsptx.auth.session import auth_manager
from rsptx.db.sync_session import engine
from rsptx.configuration import settings
from rsptx.data_types.answer_storage import (
    CODE_TABLE_TYPES,
    IFRAME_QUESTION_TYPES,
    QTYPE_TO_TABLE,
)
from rsptx.data_types.interactions import PAGE_KEY_PREFIX
from rsptx.db.crud import fetch_all_course_attributes, fetch_deadline_exception
from rsptx.endpoint_validators import instructor_role_required, with_course
from rsptx.grading_helpers.comments import display_comment
from rsptx.logging import rslogger
from rsptx.response_helpers import prepare_question_htmlsrc
from rsptx.response_helpers.core import get_webpack_static_imports
from rsptx.templates import format_course_datetime, get_shared_templates

# ---------------------------------------------------------------------------
# Router
# ---------------------------------------------------------------------------

router = APIRouter(
    prefix="/analytics",
    tags=["analytics"],
)

templates = get_shared_templates()


# ---------------------------------------------------------------------------
def _format_duedate(value, course_timezone: Optional[str]) -> str:
    """Render a duedate read via pandas as a course-local date string.

    ``pd.read_sql_query`` yields ``pd.Timestamp`` (a ``datetime`` subclass) and
    ``pd.NaT`` for nulls, and ``NaT`` is not caught by an ``is None`` check, so
    screen for it before handing off to the shared formatter.
    """
    if value is None or pd.isna(value):
        return ""
    if hasattr(value, "to_pydatetime"):
        value = value.to_pydatetime()
    return format_course_datetime(
        value, course_timezone, fmt="%Y-%m-%d", show_timezone=False
    )


# Redis helpers
# ---------------------------------------------------------------------------

TASK_TTL_SECONDS = 1800  # 30 minutes

# One client of each flavour per process, built on first use. ``from_url``
# constructs a *new* connection pool every time it is called, so calling it per
# request leaked a pool -- and its sockets -- on every poll of a running report.
# Both clients are internally pooled and safe to share.
_sync_client: Optional[redis_lib.Redis] = None
_async_client: Optional[aioredis.Redis] = None


def _get_redis() -> redis_lib.Redis:
    """Return the shared blocking client; only use it from a worker thread."""
    global _sync_client
    if _sync_client is None:
        _sync_client = redis_lib.from_url(settings.redis_uri, decode_responses=True)
    return _sync_client


def _get_async_redis() -> aioredis.Redis:
    """Return the shared asyncio client, for use from request handlers.

    The blocking client's ``get``/``set`` are ordinary socket round trips. Called
    from an ``async def`` handler they stall the event loop, and the two
    result-polling endpoints are hit every second or two for the whole life of a
    report -- once per instructor watching one.
    """
    global _async_client
    if _async_client is None:
        _async_client = aioredis.from_url(settings.redis_uri, decode_responses=True)
    return _async_client


def _to_csv(records: list, na_rep: str) -> str:
    """Render cached report records as CSV.

    Blocking (pandas); call via ``asyncio.to_thread``. A full-course report is
    a wide table -- one column per student -- so this is not free.
    """
    # convert_dtypes: a count column with blank cells comes back from the JSON
    # records as float, and would be written as 2.0 rather than 2.
    return pd.DataFrame(records).convert_dtypes().to_csv(index=False, na_rep=na_rep)


def _task_key(task_id: str) -> str:
    return f"subchapoverview:{task_id}"


def _set_task(r: redis_lib.Redis, task_id: str, payload: dict) -> None:
    r.set(_task_key(task_id), json.dumps(payload), ex=TASK_TTL_SECONDS)


async def _aset_task(key: str, payload: dict) -> None:
    """Store a task payload under the already-built ``key``."""
    await _get_async_redis().set(key, json.dumps(payload), ex=TASK_TTL_SECONDS)


async def _aget_task(key: str) -> Optional[dict]:
    """Read a task payload, or None if it never existed or has expired."""
    raw = await _get_async_redis().get(key)
    if raw is None:
        return None
    return json.loads(raw)


# ---------------------------------------------------------------------------
# Background report generation
# ---------------------------------------------------------------------------

ANSWER_TABLES = [
    "mchoice_answers",
    "fitb_answers",
    "parsons_answers",
    "codelens_answers",
    "clickablearea_answers",
    "splice_answers",
    "dragndrop_answers",
    "unittest_answers",
]

# Subset that have a boolean `correct` column (used by student drilldown)
CORRECT_ANSWER_TABLES = [
    "mchoice_answers",
    "fitb_answers",
    "parsons_answers",
    "codelens_answers",
    "clickablearea_answers",
    "splice_answers",
    "dragndrop_answers",
    "unittest_answers",
    "matching_answers",
    "microparsons_answers",
    "webwork_answers",
]


def _build_report(
    task_id: str,
    course_name: str,
    base_course: str,
    chapter: str,
    tablekind: str,
) -> None:
    """Run in a BackgroundTask. Writes result JSON to Redis."""
    r = _get_redis()
    try:
        if tablekind == "correctcount":
            data = _make_correct_count(engine, course_name, base_course, chapter)
        else:
            data = _make_activity_table(
                engine, course_name, base_course, chapter, tablekind
            )

        _set_task(r, task_id, {"status": "complete", "data": data})
    except Exception as exc:
        rslogger.exception(f"subchapoverview background task {task_id} failed: {exc}")
        _set_task(r, task_id, {"status": "error", "message": str(exc)})


def _chapter_clause(column: str, chapter: str, params: dict) -> str:
    """Return a bound ``and <column> = %(chapter)s`` fragment, or ``""`` for all.

    The chapter label arrives in a request body, so it is bound as a parameter
    rather than interpolated: the previous ``f"and chapter = \'{chapter}\'"``
    put caller-supplied text straight into the SQL.

    :param column: the qualified column to compare, e.g. ``questions.chapter``.
    :param chapter: the requested chapter label, or ``"all"``.
    :param params: the query's parameter dict; mutated to carry ``chapter``.
    :return: a SQL fragment to splice into the query.
    :rtype: str
    """
    if chapter == "all":
        return ""
    params["chapter"] = chapter
    return f"and {column} = %(chapter)s"


def _student_label(last_name: str, first_name: str, username: str) -> str:
    """Build the "Last, First (username)" column label used by the activity tables.

    subchapoverview.js extracts the username from the trailing parens to build a
    link to the student_detail drilldown page, so the format matters.
    """
    return f"{last_name}, {first_name} ({username})"


def _enrolled_students(engine, course_name: str) -> pd.DataFrame:
    """Return username/first_name/last_name for everyone enrolled in a course.

    The reports pivot over recorded work, so a student who has done nothing
    produces no column at all and silently disappears from the report. This is
    used to backfill those students.
    """
    students = pd.read_sql_query(
        """
        select distinct auth_user.username, auth_user.first_name, auth_user.last_name
        from auth_user
        join user_courses on user_courses.user_id = auth_user.id
        join courses on courses.id = user_courses.course_id
        where courses.course_name = %(course_name)s
        """,
        engine,
        params={"course_name": course_name},
    )

    if students.empty:
        return students

    # Remove LTI anonymous users (38+ digit @ usernames)
    return students[~students.username.str.contains(r"^\d{38,}@", regex=True)]


def _pad_with_enrolled(pt: pd.DataFrame, labels: list, fill_value) -> pd.DataFrame:
    """Add a column for each missing label, then sort the columns by name."""
    for label in labels:
        if label not in pt.columns:
            pt[label] = fill_value

    return pt[sorted(pt.columns, key=lambda col: str(col).lower())]


# The aggregate and pivot index for each table kind. The aggregation runs in
# PostgreSQL rather than in pandas because the un-aggregated form of this query
# returns one row per recorded click: for a large course that is millions of
# rows, and building/pivoting that DataFrame holds the GIL for seconds at a
# time. A worker thread holding the GIL stalls the event loop just as surely as
# blocking on it directly -- which is exactly what the pool monitor reports as
# loop lag. Aggregating first turns the result into one row per
# (student, subchapter), which is what the report actually displays.
#
# The rows come from user_interactions, one per (student, item) with the
# interaction count and first/last times already summarized, rather than from
# useinfo's raw click log.
_ACTIVITY_AGGREGATES = {
    "sccount": ("count(distinct ui.div_id)", ["chapter", "subchapter"], False),
    "dividmin": (
        "min(ui.first_interaction)",
        ["chapter", "subchapter", "div_id"],
        True,
    ),
    "dividmax": (
        "max(ui.last_interaction)",
        ["chapter", "subchapter", "div_id"],
        True,
    ),
}
_DEFAULT_ACTIVITY_AGGREGATE = (
    "sum(ui.interactions)",
    ["chapter", "subchapter", "div_id"],
    False,
)


# Column names for the label columns of the chapter reports.  They are also
# the CSV's headers.  subchapoverview.js pins them and links every other
# column (a student) to the student's detail page.
SECTION = "Section"
ACTIVITIES = "Activities"
EXERCISE = "Exercise"


def _sections(engine, base_course: str, chapter: str) -> pd.DataFrame:
    """The book's sections in reading order, each with its report label.

    :return: ``chapter_label``, ``sub_chapter_label``, ``order`` and
        ``Section``, e.g. "2.1 What Is a Computer?".
    """
    params = {"base_course": base_course}
    ch_clause = _chapter_clause("chapters.chapter_label", chapter, params)
    sections = pd.read_sql_query(
        f"""
        select chapter_num, sub_chapter_num, chapter_label, sub_chapter_label,
               sub_chapter_name
        from sub_chapters
        join chapters on chapters.id = sub_chapters.chapter_id
        where chapters.course_id = %(base_course)s {ch_clause}
        order by chapter_num, sub_chapter_num
        """,
        engine,
        params=params,
    )
    sections[SECTION] = [
        f"{c}.{n} {name}"
        for c, n, name in zip(
            sections.chapter_num, sections.sub_chapter_num, sections.sub_chapter_name
        )
    ]
    sections["order"] = range(len(sections))
    return sections[["chapter_label", "sub_chapter_label", "order", SECTION]]


def _section_report(
    pt: pd.DataFrame, sections: pd.DataFrame, students: list, fill_value
) -> pd.DataFrame:
    """Lay a pivot of student work out over the book's sections.

    :param pt: the pivot with ``chapter`` and ``subchapter`` (and maybe
        ``div_id``) as columns and one column per student.
    :param fill_value: for a student with no work in a section: 0 for the
        correct-answer count, None (a blank cell, "not started") otherwise.
    :return: every section in reading order, including those nobody has
        worked in.  Work in a section missing from the book's table of
        contents is kept, labelled "chapter/subchapter", at the end.
    """
    report = sections.merge(
        pt,
        left_on=["chapter_label", "sub_chapter_label"],
        right_on=["chapter", "subchapter"],
        how="outer",
    )
    unlisted = report[SECTION].isna()
    report.loc[unlisted, SECTION] = (
        report.loc[unlisted, "chapter"] + "/" + report.loc[unlisted, "subchapter"]
    )
    report.loc[unlisted, "chapter_label"] = report.loc[unlisted, "chapter"]
    report.loc[unlisted, "sub_chapter_label"] = report.loc[unlisted, "subchapter"]
    report["order"] = report["order"].fillna(len(sections))
    sort_by = ["order", "div_id"] if "div_id" in report.columns else ["order"]
    report = report.sort_values(sort_by, kind="stable", na_position="first")
    if fill_value is not None:
        # The merge leaves NaN (and so floats) where a section has no work.
        report[students] = (
            report[students].astype("float64").fillna(fill_value).astype("int64")
        )
    return report.reset_index(drop=True)


def _records(report: pd.DataFrame) -> list:
    """The report as JSON-ready records; times become ISO 8601 UTC with a Z."""
    return json.loads(report.to_json(orient="records", date_format="iso"))


def _make_activity_table(
    engine,
    course_name: str,
    base_course: str,
    chapter: str,
    tablekind: str,
) -> list:
    """Builds sccount / dividmin / dividmax pivot tables.

    Times are sent as UTC instants; the page shows them on the reader's clock.
    """
    agg_expr, idxlist, is_timestamp = _ACTIVITY_AGGREGATES.get(
        tablekind, _DEFAULT_ACTIVITY_AGGREGATE
    )
    params = {"base_course": base_course, "course_name": course_name}
    ch_clause = _chapter_clause("questions.chapter", chapter, params)

    # div_id is only in the index for the per-exercise tables; leaving it out of
    # the GROUP BY for sccount is what collapses the result to one row per
    # subchapter per student.
    extra_group = ", ui.div_id" if "div_id" in idxlist else ""

    # The student label and the LTI-anonymous filter used to be per-row pandas
    # work over the raw click log. In SQL they cost nothing.
    data = pd.read_sql_query(
        f"""
        select auth_user.last_name || ', ' || auth_user.first_name
                   || ' (' || ui.sid || ')' as sid,
               questions.chapter, questions.subchapter{extra_group},
               {agg_expr} as value
        from user_interactions ui
        join questions on ui.div_id = questions.name
                      and questions.base_course = %(base_course)s {ch_clause}
        join auth_user on auth_user.username = ui.sid
        where ui.course_name = %(course_name)s
          and auth_user.active = 'T'
          and auth_user.username !~ '^[0-9]{{38,}}@'
        group by 1, questions.chapter, questions.subchapter{extra_group}
        """,
        engine,
        params=params,
        parse_dates=["value"] if is_timestamp else None,
    )

    if data.empty:
        rslogger.warning(f"Empty dataframe for subchapoverview {course_name}/{chapter}")
        return []

    if is_timestamp:
        # Stored as naive UTC.  Marking them UTC makes the JSON say so ("Z").
        data["value"] = data["value"].dt.tz_localize("UTC")

    # One row per (index, student) already, so "first" simply reshapes.
    pt = data.pivot_table(index=idxlist, values="value", columns="sid", aggfunc="first")

    if pt.empty:
        return []

    # Students with no recorded activity produce no column in the pivot, which
    # made them vanish from the report entirely. Backfill them so the report
    # lists the whole roster.
    #
    # A section a student has not started is left blank, never 0, in every
    # table kind (#1747). Instructors rely on telling "not started" apart from
    # a recorded number, and that is how the web2py report wrote it.
    fill_value = None
    enrolled = _enrolled_students(engine, course_name)
    pt = _pad_with_enrolled(
        pt,
        [
            _student_label(row.last_name, row.first_name, row.username)
            for row in enrolled.itertuples(index=False)
        ],
        fill_value,
    )
    students = list(pt.columns)

    report = _section_report(
        pt.reset_index(), _sections(engine, base_course, chapter), students, fill_value
    )
    if not is_timestamp:
        # Nullable ints: 2 rather than 2.0, and a blank where nothing was done.
        report[students] = report[students].astype("float64").astype("Int64")

    if tablekind != "sccount":
        report[EXERCISE] = report["div_id"]
        return _records(report[[SECTION, EXERCISE] + students])

    act_count = pd.read_sql_query(
        """
        select chapter, subchapter, count(*) as act_count
        from questions
        where base_course = %(base_course)s and from_source = 'T'
        group by chapter, subchapter
        """,
        engine,
        params={"base_course": base_course},
    )
    report = report.drop(columns=["chapter", "subchapter"]).merge(
        act_count,
        left_on=["chapter_label", "sub_chapter_label"],
        right_on=["chapter", "subchapter"],
        how="left",
    )
    # The count includes the page itself.
    report[ACTIVITIES] = (report["act_count"] - 1).astype("Int64")
    return _records(report[[SECTION, ACTIVITIES] + students])


def _make_correct_count(
    engine,
    course_name: str,
    base_course: str,
    chapter: str,
) -> list:
    """Builds the correctcount pivot table from all answer tables."""
    # Both the ``correct`` test and the chapter filter used to run in pandas,
    # after every answer row in the course had been pulled out of eight tables
    # and joined to ``questions``. Pushing them -- and the de-duplication and the
    # count -- into SQL turns a frame with one row per submission into one row
    # per (subchapter, student). See ``_ACTIVITY_AGGREGATES`` for why the size of
    # that frame is what the admin server's loop lag was really about.
    params = {"course_name": course_name, "base_course": base_course}
    ch_clause = _chapter_clause("questions.chapter", chapter, params)

    # ``union all`` rather than ``union``: the ``select distinct`` below subsumes
    # the cross-table de-duplication the old query paid for twice.
    union_parts = "\n            union all\n            ".join(
        f"(select div_id, sid, percent from {tbl}"
        f" where course_name = %(course_name)s and correct = 'T')"
        for tbl in ANSWER_TABLES
    )
    # Grouped by chapter as well as section: section labels such as
    # "exercises" repeat from chapter to chapter.  Students are labelled as in
    # the other reports.
    df = pd.read_sql_query(
        f"""
        select d.chapter, d.subchapter,
               auth_user.last_name || ', ' || auth_user.first_name
                   || ' (' || d.sid || ')' as sid,
               count(*) as n
        from (
            select distinct T.div_id, T.sid, T.percent,
                   questions.chapter, questions.subchapter
            from (
            {union_parts}
            ) as T
            join questions on T.div_id = questions.name
                          and questions.base_course = %(base_course)s {ch_clause}
        ) as d
        join auth_user on auth_user.username = d.sid
        group by 1, 2, 3
        """,
        engine,
        params=params,
    )

    if df.empty:
        return []

    # One row per (section, student) already, so this only reshapes.
    pt = df.pivot_table(
        index=["chapter", "subchapter"],
        columns="sid",
        values="n",
        aggfunc="sum",
        fill_value=0,
    )

    # Ensure all enrolled students appear (even those with 0 correct)
    enrolled = _enrolled_students(engine, course_name)
    pt = _pad_with_enrolled(
        pt,
        [
            _student_label(row.last_name, row.first_name, row.username)
            for row in enrolled.itertuples(index=False)
        ],
        0,
    )
    students = list(pt.columns)

    report = _section_report(
        pt.reset_index(), _sections(engine, base_course, chapter), students, 0
    )
    return _records(report[[SECTION] + students])


# ---------------------------------------------------------------------------
# Student drilldown helpers
# ---------------------------------------------------------------------------


def _build_student_detail(
    engine,
    course_name: str,
    base_course: str,
    sid: str,
    tz_offset_hours: float,
) -> dict:
    """
    Returns two lists of records for the student detail page:
      - ``subchapter_summary``: one row per subchapter with visit/attempt counts
      - ``exercise_detail``:    one row per exercise with click counts and answer status
    """
    tdoff = pd.Timedelta(hours=tz_offset_hours)

    # ------------------------------------------------------------------
    # 1. Activity from user_interactions (this student's clicks, summarized)
    # ------------------------------------------------------------------
    # Use a DISTINCT subquery on questions so that if a div_id appears more
    # than once in the questions table (duplicate rows or multi-chapter entries)
    # we still get exactly one (chapter, subchapter) per div_id.  Without this,
    # the plain JOIN fans out and inflates count(*) / sum() values.
    activity = pd.read_sql_query(
        """
        select ui.div_id, q.chapter, q.subchapter,
               sum(ui.interactions) as clicks,
               min(ui.first_interaction) as first_visit,
               max(ui.last_interaction) as last_visit
        from user_interactions ui
        join (
            select distinct name, chapter, subchapter
            from questions
            where base_course = %(base_course)s
        ) q on ui.div_id = q.name
        where ui.course_name = %(course_name)s and ui.sid = %(sid)s
        group by ui.div_id, q.chapter, q.subchapter
        order by q.chapter, q.subchapter, ui.div_id
        """,
        engine,
        params={"base_course": base_course, "course_name": course_name, "sid": sid},
        parse_dates=["first_visit", "last_visit"],
    )

    # Apply timezone offset
    if not activity.empty:
        # Vectorized: ``.map(lambda ...)`` over a datetime column is a Python
        # call per row, and every one of them holds the GIL.
        activity["first_visit"] = activity["first_visit"] - tdoff
        activity["last_visit"] = activity["last_visit"] - tdoff

    # ------------------------------------------------------------------
    # 2. Answers from all graded answer tables
    # ------------------------------------------------------------------
    union_parts = "\n    union all\n    ".join(
        f"(select div_id, correct, percent, timestamp"
        f" from {tbl}"
        f" where course_name = %(course_name)s and sid = %(sid)s)"
        for tbl in CORRECT_ANSWER_TABLES
    )
    answers = pd.read_sql_query(
        f"select div_id, correct, percent, timestamp from ({union_parts}) as t",
        engine,
        params={"course_name": course_name, "sid": sid},
        parse_dates=["timestamp"],
    )

    if not answers.empty:
        ans_agg = (
            answers.groupby("div_id")
            .agg(
                attempts=("correct", "count"),
                correct_count=("correct", lambda x: (x == "T").sum()),
                last_answer=(
                    "timestamp",
                    lambda x: (
                        (x.max() - tdoff).isoformat() if pd.notna(x.max()) else None
                    ),
                ),
            )
            .reset_index()
        )
        ans_agg["ever_correct"] = ans_agg["correct_count"] > 0
    else:
        ans_agg = pd.DataFrame(
            columns=[
                "div_id",
                "attempts",
                "correct_count",
                "ever_correct",
                "last_answer",
            ]
        )

    # ------------------------------------------------------------------
    # 3. Total activities available per subchapter (from questions table)
    # ------------------------------------------------------------------
    act_count = pd.read_sql_query(
        """
        select chapter, subchapter, count(*) as total_activities
        from questions
        where base_course = %(base_course)s and from_source = 'T'
        group by chapter, subchapter
        """,
        engine,
        params={"base_course": base_course},
    )

    # ------------------------------------------------------------------
    # 4. Build exercise detail rows (one per div_id)
    # ------------------------------------------------------------------
    if activity.empty:
        exercise_detail = []
    else:
        detail = activity.merge(ans_agg, on="div_id", how="left")
        detail["first_visit"] = detail["first_visit"].dt.strftime("%Y-%m-%d %H:%M")
        detail["last_visit"] = detail["last_visit"].dt.strftime("%Y-%m-%d %H:%M")

        # Human-readable correct column
        def _correct_label(row):
            if pd.isna(row.get("attempts")) or row["attempts"] == 0:
                return ""
            return "Yes" if row["ever_correct"] else "No"

        detail["correct"] = detail.apply(_correct_label, axis=1)
        detail["attempts"] = detail["attempts"].fillna(0).astype(int)
        detail = detail.rename(
            columns={
                "div_id": "Exercise",
                "chapter": "Chapter",
                "subchapter": "Subchapter",
                "clicks": "Clicks",
                "attempts": "Attempts",
                "correct": "Correct",
                "first_visit": "First Visit",
                "last_visit": "Last Visit",
            }
        )
        cols = [
            "Chapter",
            "Subchapter",
            "Exercise",
            "Clicks",
            "Attempts",
            "Correct",
            "First Visit",
            "Last Visit",
        ]
        exercise_detail = json.loads(detail[cols].to_json(orient="records"))

    # ------------------------------------------------------------------
    # 5. Build subchapter summary (one per chapter/subchapter)
    # ------------------------------------------------------------------
    if activity.empty:
        subchapter_summary = []
    else:
        sc = (
            activity.groupby(["chapter", "subchapter"])
            .agg(
                exercises_visited=("div_id", "nunique"),
                total_clicks=("clicks", "sum"),
                first_visit=("first_visit", "min"),
                last_visit=("last_visit", "max"),
            )
            .reset_index()
        )

        # Add answer stats per subchapter
        if not ans_agg.empty:
            ans_with_sc = ans_agg.merge(
                activity[["div_id", "chapter", "subchapter"]].drop_duplicates(),
                on="div_id",
                how="left",
            )
            sc_ans = (
                ans_with_sc.groupby(["chapter", "subchapter"])
                .agg(
                    attempted=("attempts", "sum"),
                    correct_sum=("correct_count", "sum"),
                )
                .reset_index()
            )
            sc = sc.merge(sc_ans, on=["chapter", "subchapter"], how="left")
        else:
            sc["attempted"] = 0
            sc["correct_sum"] = 0

        sc = sc.merge(act_count, on=["chapter", "subchapter"], how="left")
        sc["attempted"] = sc["attempted"].fillna(0).astype(int)
        sc["correct_sum"] = sc["correct_sum"].fillna(0).astype(int)
        sc["total_activities"] = sc["total_activities"].fillna(0).astype(int)
        sc["first_visit"] = sc["first_visit"].dt.strftime("%Y-%m-%d %H:%M")
        sc["last_visit"] = sc["last_visit"].dt.strftime("%Y-%m-%d %H:%M")

        sc = sc.rename(
            columns={
                "chapter": "Chapter",
                "subchapter": "Subchapter",
                "exercises_visited": "Visited",
                "total_activities": "Available",
                "total_clicks": "Total Clicks",
                "attempted": "Answered",
                "correct_sum": "Correct",
                "first_visit": "First Visit",
                "last_visit": "Last Visit",
            }
        )
        sc_cols = [
            "Chapter",
            "Subchapter",
            "Visited",
            "Available",
            "Total Clicks",
            "Answered",
            "Correct",
            "First Visit",
            "Last Visit",
        ]
        subchapter_summary = json.loads(sc[sc_cols].to_json(orient="records"))

    return {
        "subchapter_summary": subchapter_summary,
        "exercise_detail": exercise_detail,
    }


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


def _fetch_chapters(base_course: str) -> list:
    """Return the chapter list for ``base_course``.

    Blocking (pandas + psycopg2); call via ``asyncio.to_thread``.
    """
    chapters_df = pd.read_sql_query(
        """
        select chapter_name, chapter_label
        from chapters
        where course_id = %(base_course)s
        order by chapter_num
        """,
        engine,
        params={"base_course": base_course},
    )
    return chapters_df.to_dict(orient="records")


@router.get("/subchapoverview", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_subchapoverview(
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """Serve the chapter overview report shell page."""
    chapters = await asyncio.to_thread(_fetch_chapters, course.base_course)

    context = {
        "request": request,
        "user": user,
        "course": course,
        "chapters": chapters,
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
    }
    return templates.TemplateResponse(
        request, "admin/analytics/subchapoverview.html", context
    )


@router.post("/subchapoverview/generate")
@instructor_role_required()
@with_course()
async def generate_subchapoverview(
    request: Request,
    background_tasks: BackgroundTasks,
    user=Depends(auth_manager),
    course=None,
):
    """
    Accept report parameters, store a 'pending' marker in Redis, and kick off
    the background report generation. Returns a task_id for polling.

    Times in the report are UTC; the page shows them on the reader's clock.
    """
    body = await request.json()
    chapter = body.get("chapter", "")
    tablekind = body.get("tablekind", "sccount")

    if not chapter:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="chapter is required",
        )

    task_id = str(uuid.uuid4())
    await _aset_task(_task_key(task_id), {"status": "pending"})

    background_tasks.add_task(
        _build_report,
        task_id=task_id,
        course_name=course.course_name,
        base_course=course.base_course,
        chapter=chapter,
        tablekind=tablekind,
    )

    rslogger.info(
        f"Queued subchapoverview task {task_id} for {course.course_name} "
        f"chapter={chapter} tablekind={tablekind}"
    )
    return JSONResponse({"task_id": task_id, "status": "pending"})


@router.get("/subchapoverview/result/{task_id}")
@instructor_role_required()
async def get_subchapoverview_result(
    task_id: str,
    request: Request,
    user=Depends(auth_manager),
):
    """Poll Redis for the status/result of a previously submitted report task."""
    payload = await _aget_task(_task_key(task_id))
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found or expired",
        )
    return JSONResponse(payload)


@router.get("/subchapoverview/csv/{task_id}")
@instructor_role_required()
@with_course()
async def download_subchapoverview_csv(
    task_id: str,
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """Stream the cached report as a CSV download."""
    payload = await _aget_task(_task_key(task_id))
    if payload is None or payload.get("status") != "complete":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found, not yet complete, or expired",
        )

    csv_content = await asyncio.to_thread(_to_csv, payload["data"], " ")

    filename = f"data_for_{course.course_name}.csv"
    return StreamingResponse(
        iter([csv_content]),
        media_type="application/vnd.ms-excel",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


# ---------------------------------------------------------------------------
# Assignment Overview — Redis helpers
# ---------------------------------------------------------------------------


def _ao_task_key(task_id: str) -> str:
    return f"assignmentoverview:{task_id}"


def _set_ao_task(r: redis_lib.Redis, task_id: str, payload: dict) -> None:
    r.set(_ao_task_key(task_id), json.dumps(payload), ex=TASK_TTL_SECONDS)


# ---------------------------------------------------------------------------
# Assignment Overview — background report generation
# ---------------------------------------------------------------------------


def _build_assignment_report(
    task_id: str,
    assignment_id: int,
    course_name: str,
) -> None:
    """Run in a BackgroundTask. Builds per-question stats for an assignment."""
    r = _get_redis()
    try:
        data = _make_assignment_table(engine, assignment_id, course_name)
        _set_ao_task(
            r,
            task_id,
            {"status": "complete", "data": data, "assignment_id": assignment_id},
        )
    except Exception as exc:
        rslogger.exception(
            f"assignmentoverview background task {task_id} failed: {exc}"
        )
        _set_ao_task(r, task_id, {"status": "error", "message": str(exc)})


def _reading_interactions(
    engine, course_name: str, reading_ids: list, sid: Optional[str] = None
) -> pd.DataFrame:
    """Interaction counts for the readings (``page`` questions) in an assignment.

    A reading's own name is never logged.  What a student does with a reading
    is open the page -- tracked in ``user_interactions`` under the page's
    ``page_interaction_key``, ``page:<chapter>/<subchapter>`` -- and work the
    activities on it.  Both count here, with the same activities the reading
    progress bar counts: from the book source, not optional.

    Returns one row per (sid, reading) with the columns of the main
    interactions query.  Blocking (pandas); call from a worker thread.
    """
    columns = ["sid", "div_id", "interactions", "first_interaction", "last_interaction"]
    if not reading_ids:
        return pd.DataFrame(columns=columns)
    sid_clause = "AND ui.sid = %(sid)s" if sid else ""
    return pd.read_sql_query(
        f"""
        WITH pages AS (
            SELECT q.name, q.base_course, q.chapter, q.subchapter,
                   '{PAGE_KEY_PREFIX}' || q.chapter || '/' || q.subchapter AS key
            FROM questions q
            WHERE q.id = ANY(%(reading_ids)s)
        ),
        items AS (
            SELECT p.name, p.key AS div_id FROM pages p
            UNION
            SELECT p.name, a.name
            FROM questions a
            JOIN pages p
              ON a.base_course = p.base_course
             AND a.chapter = p.chapter
             AND a.subchapter = p.subchapter
            WHERE a.from_source = 'T'
              AND (a.optional = 'F' OR a.optional IS NULL)
              AND a.question_type <> 'page'
        )
        SELECT ui.sid, i.name AS div_id,
               SUM(ui.interactions) AS interactions,
               MIN(ui.first_interaction) AS first_interaction,
               MAX(ui.last_interaction) AS last_interaction
        FROM user_interactions ui
        JOIN items i ON i.div_id = ui.div_id
        WHERE ui.course_name = %(course_name)s {sid_clause}
        GROUP BY ui.sid, i.name
        """,
        engine,
        params={"course_name": course_name, "reading_ids": reading_ids, "sid": sid},
        parse_dates=["first_interaction", "last_interaction"],
    )


def _question_labels(questions: pd.DataFrame) -> list:
    """What to call each question in the report, as the dash pages do.

    A reading is named by its section ("Constant References"), an exercise by
    its number in the book ("Exercise 2.12.2"); either falls back to the
    question's name when the book has no better one.
    """
    labels = []
    for row in questions.itertuples(index=False):
        if row.reading_assignment == "T" or row.question_type == "page":
            better = row.sub_chapter_name
        else:
            better = row.qnumber
        better = better.strip() if isinstance(better, str) else ""
        labels.append(better or row.div_id)
    return labels


def _make_assignment_table(
    engine,
    assignment_id: int,
    course_name: str,
) -> list:
    """
    Build the assignment overview pivot table.

    Rows = questions in the assignment (sorted by sorting_priority).
    Fixed stat columns: Question, Type, Points, Interactions, First, Last,
                        # Correct, # Incorrect, # Never Tried, Avg Score.
    Per-student columns: their score from question_grades (or blank if none).

    Every figure is over the enrolled students only -- the same people as the
    student columns -- so instructors' own work doesn't count.  First and Last
    are UTC instants; the page shows them on the reader's clock.
    """
    # 1. Questions in this assignment
    questions = pd.read_sql_query(
        """
        SELECT q.id AS question_id, q.name AS div_id, q.question_type,
               q.qnumber, sc.sub_chapter_name, aq.reading_assignment,
               aq.points, aq.sorting_priority
        FROM assignment_questions aq
        JOIN questions q ON q.id = aq.question_id
        LEFT JOIN chapters c
               ON c.course_id = q.base_course AND c.chapter_label = q.chapter
        LEFT JOIN sub_chapters sc
               ON sc.chapter_id = c.id AND sc.sub_chapter_label = q.subchapter
        WHERE aq.assignment_id = %(assignment_id)s
        ORDER BY aq.sorting_priority, aq.id
        """,
        engine,
        params={"assignment_id": assignment_id},
    )
    if questions.empty:
        return []
    questions["question_label"] = _question_labels(questions)

    div_ids = questions["div_id"].tolist()

    # 2. Enrolled students (non-LTI, non-instructor)
    enrolled = pd.read_sql_query(
        """
        SELECT DISTINCT u.username, u.first_name, u.last_name
        FROM user_courses uc
        JOIN auth_user u ON u.id = uc.user_id
        WHERE uc.course_id = (
            SELECT id FROM courses WHERE course_name = %(course_name)s
        )
          AND u.id NOT IN (
            SELECT instructor FROM course_instructor
            WHERE course = (
                SELECT id FROM courses WHERE course_name = %(course_name)s
            )
          )
        ORDER BY u.last_name, u.first_name, u.username
        """,
        engine,
        params={"course_name": course_name},
    )
    enrolled = enrolled[
        ~enrolled["username"].str.contains(r"^\d{38,}@", regex=True, na=False)
    ]
    n_enrolled = len(enrolled)

    # 3. Interaction data from user_interactions
    interactions = pd.read_sql_query(
        """
        SELECT sid, div_id, interactions, first_interaction, last_interaction
        FROM user_interactions
        WHERE course_name = %(course_name)s
          AND div_id = ANY(%(div_ids)s)
        """,
        engine,
        params={"course_name": course_name, "div_ids": div_ids},
        parse_dates=["first_interaction", "last_interaction"],
    )
    reading_ids = questions.loc[
        questions["question_type"] == "page", "question_id"
    ].tolist()
    readings = _reading_interactions(engine, course_name, reading_ids)
    if not readings.empty:
        interactions = pd.concat([interactions, readings], ignore_index=True)

    # 4. Per-question scores from question_grades (use grades table as primary source)
    scores = pd.read_sql_query(
        """
        SELECT sid, div_id, score
        FROM question_grades
        WHERE course_name = %(course_name)s
          AND div_id = ANY(%(div_ids)s)
        """,
        engine,
        params={"course_name": course_name, "div_ids": div_ids},
    )

    # Instructors, and anyone else not enrolled as a student, have no column
    # in the report; counting their work made "# Correct" disagree with the
    # columns and "# Never Tried" too small.
    students = set(enrolled["username"])
    interactions = interactions[interactions["sid"].isin(students)]
    scores = scores[scores["sid"].isin(students)]

    # 5. Class-wide stats per question
    if not interactions.empty:
        int_stats = (
            interactions.groupby("div_id")
            .agg(
                total_interactions=("interactions", "sum"),
                first_interaction=("first_interaction", "min"),
                last_interaction=("last_interaction", "max"),
            )
            .reset_index()
        )
    else:
        int_stats = pd.DataFrame(
            columns=[
                "div_id",
                "total_interactions",
                "first_interaction",
                "last_interaction",
            ]
        )

    if not scores.empty:
        score_stats = (
            scores.groupby("div_id")
            .agg(
                n_correct=("score", lambda x: (x > 0).sum()),
                n_attempted=("score", "count"),
                avg_score=("score", "mean"),
            )
            .reset_index()
        )
        score_stats["n_incorrect"] = (
            score_stats["n_attempted"] - score_stats["n_correct"]
        )
        score_stats["n_never_tried"] = n_enrolled - score_stats["n_attempted"]
    else:
        score_stats = pd.DataFrame(
            columns=[
                "div_id",
                "n_correct",
                "n_incorrect",
                "n_never_tried",
                "avg_score",
            ]
        )

    # 6. Per-student score pivot (student label → score per question)
    # Build label map for all enrolled students regardless of whether they have scores.
    if not enrolled.empty:
        enrolled["label"] = (
            enrolled["last_name"]
            + ", "
            + enrolled["first_name"]
            + " ("
            + enrolled["username"]
            + ")"
        )
        label_map = dict(zip(enrolled["username"], enrolled["label"]))
    else:
        label_map = {}

    if not scores.empty and label_map:
        scores_labeled = scores.copy()
        scores_labeled["label"] = scores_labeled["sid"].map(label_map)
        scores_labeled = scores_labeled.dropna(subset=["label"])
        if not scores_labeled.empty:
            score_pivot = scores_labeled.pivot_table(
                index="div_id",
                columns="label",
                values="score",
                aggfunc="first",
            ).reset_index()
        else:
            score_pivot = pd.DataFrame({"div_id": list(div_ids)})
    else:
        score_pivot = pd.DataFrame({"div_id": list(div_ids)})

    # Ensure every enrolled student has a column, even with no scores at all.
    for label in label_map.values():
        if label not in score_pivot.columns:
            score_pivot[label] = None

    # 7. Merge everything onto the questions frame
    result = questions[
        ["div_id", "question_label", "question_type", "points", "sorting_priority"]
    ].copy()
    result = result.merge(int_stats, on="div_id", how="left")
    result = result.merge(
        score_stats[
            ["div_id", "n_correct", "n_incorrect", "n_never_tried", "avg_score"]
        ],
        on="div_id",
        how="left",
    )
    result = result.merge(score_pivot, on="div_id", how="left")

    result["total_interactions"] = result["total_interactions"].fillna(0).astype(int)
    result["n_correct"] = result["n_correct"].fillna(0).astype(int)
    result["n_incorrect"] = result["n_incorrect"].fillna(0).astype(int)
    result["n_never_tried"] = result["n_never_tried"].fillna(n_enrolled).astype(int)
    result["avg_score"] = result["avg_score"].fillna(0.0).round(2)

    # Stored as naive UTC.  Marked UTC, the JSON says so ("...Z").
    for col in ("first_interaction", "last_interaction"):
        result[col] = pd.to_datetime(result[col]).dt.tz_localize("UTC")

    result = result.sort_values("sorting_priority")

    result = result.rename(
        columns={
            "question_label": "Question",
            "question_type": "Type",
            "points": "Points",
            "total_interactions": "Interactions",
            "first_interaction": "First",
            "last_interaction": "Last",
            "n_correct": "# Correct",
            "n_incorrect": "# Incorrect",
            "n_never_tried": "# Never Tried",
            "avg_score": "Avg Score",
        }
    )

    fixed_cols = [
        "Question",
        "Type",
        "# Correct",
        "# Incorrect",
        "# Never Tried",
        "Avg Score",
        "Points",
        "Interactions",
        "First",
        "Last",
    ]
    student_cols = sorted(label_map.values(), key=lambda x: x.lower())
    result = result[fixed_cols + student_cols]

    return json.loads(result.to_json(orient="records", date_format="iso"))


# ---------------------------------------------------------------------------
# Assignment Overview — student drilldown helper
# ---------------------------------------------------------------------------


def _build_assignment_student_detail(
    engine,
    assignment_id: int,
    course_name: str,
    sid: str,
    tz_offset_hours: float,
) -> list:
    """
    Per-question detail for one student within an assignment.
    Returns a list of records (one per question).
    """
    tdoff = pd.Timedelta(hours=tz_offset_hours)

    questions = pd.read_sql_query(
        """
        SELECT q.id AS question_id, q.name AS div_id, q.question_type,
               aq.points AS max_points, aq.sorting_priority,
               CASE WHEN q.question_type = 'page' AND sc.id IS NOT NULL
                    THEN c.chapter_name || '/' || sc.sub_chapter_name
                    ELSE q.name END AS label
        FROM assignment_questions aq
        JOIN questions q ON q.id = aq.question_id
        LEFT JOIN chapters c
               ON c.course_id = q.base_course AND c.chapter_label = q.chapter
        LEFT JOIN sub_chapters sc
               ON sc.chapter_id = c.id AND sc.sub_chapter_label = q.subchapter
        WHERE aq.assignment_id = %(assignment_id)s
        ORDER BY aq.sorting_priority
        """,
        engine,
        params={"assignment_id": assignment_id},
    )
    if questions.empty:
        return []

    div_ids = questions["div_id"].tolist()

    interactions = pd.read_sql_query(
        """
        SELECT div_id, interactions, first_interaction, last_interaction
        FROM user_interactions
        WHERE course_name = %(course_name)s
          AND sid = %(sid)s
          AND div_id = ANY(%(div_ids)s)
        """,
        engine,
        params={"course_name": course_name, "sid": sid, "div_ids": div_ids},
        parse_dates=["first_interaction", "last_interaction"],
    )
    reading_ids = questions.loc[
        questions["question_type"] == "page", "question_id"
    ].tolist()
    readings = _reading_interactions(engine, course_name, reading_ids, sid=sid)
    if not readings.empty:
        interactions = pd.concat(
            [interactions, readings.drop(columns="sid")], ignore_index=True
        )
    if not interactions.empty:
        interactions["first_interaction"] = interactions["first_interaction"] - tdoff
        interactions["last_interaction"] = interactions["last_interaction"] - tdoff

    scores = pd.read_sql_query(
        """
        SELECT div_id, score
        FROM question_grades
        WHERE course_name = %(course_name)s
          AND sid = %(sid)s
          AND div_id = ANY(%(div_ids)s)
        """,
        engine,
        params={"course_name": course_name, "sid": sid, "div_ids": div_ids},
    )

    result = questions[
        ["div_id", "label", "question_type", "max_points", "sorting_priority"]
    ].copy()
    if not interactions.empty:
        result = result.merge(interactions, on="div_id", how="left")
    else:
        result["interactions"] = 0
        result["first_interaction"] = None
        result["last_interaction"] = None
    if not scores.empty:
        result = result.merge(scores, on="div_id", how="left")
    else:
        result["score"] = None

    result["interactions"] = result["interactions"].fillna(0).astype(int)

    def _fmt_ts(x):
        try:
            return x.strftime("%Y-%m-%d %H:%M") if pd.notna(x) else ""
        except Exception:
            return ""

    result["first_interaction"] = result["first_interaction"].map(_fmt_ts)
    result["last_interaction"] = result["last_interaction"].map(_fmt_ts)
    result["score"] = result["score"].apply(
        lambda x: round(float(x), 2) if pd.notna(x) else ""
    )
    result = result.sort_values("sorting_priority")
    result = result.rename(
        columns={
            "label": "Question",
            "question_type": "Type",
            "max_points": "Max Points",
            "interactions": "Interactions",
            "first_interaction": "First Interaction",
            "last_interaction": "Last Interaction",
            "score": "Score",
        }
    )
    cols = [
        "Question",
        "Type",
        "Score",
        "Max Points",
        "Interactions",
        "First Interaction",
        "Last Interaction",
    ]
    return json.loads(result[cols].to_json(orient="records"))


# ---------------------------------------------------------------------------
# Assignment Overview — endpoints
# ---------------------------------------------------------------------------


def _fetch_assignments(course_name: str) -> list:
    """Return the non-peer assignments for ``course_name``, newest due first.

    Blocking (pandas + psycopg2); call via ``asyncio.to_thread``.
    """
    assignments_df = pd.read_sql_query(
        """
        SELECT a.id, a.name, a.duedate, a.points
        FROM assignments a
        JOIN courses c ON c.id = a.course
        WHERE c.course_name = %(course_name)s and a.is_peer = 'F'
        ORDER BY a.duedate DESC NULLS LAST
        """,
        engine,
        params={"course_name": course_name},
    )
    return assignments_df.to_dict(orient="records")


@router.get("/assignmentoverview", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_assignmentoverview(
    request: Request,
    user=Depends(auth_manager),
    course=None,
    assignment_id: Optional[int] = None,
):
    """Serve the assignment overview report shell page.

    If ``assignment_id`` is supplied as a query parameter the template will
    pre-select that assignment and auto-generate the report on page load.
    """
    assignments = await asyncio.to_thread(_fetch_assignments, course.course_name)
    # Convert Timestamps to strings for template rendering. duedate is stored
    # as naive UTC, so it has to be shifted into the course timezone before the
    # date is taken -- a late-evening deadline lands on the following day in
    # UTC. No zone label: only the date is shown.
    for row in assignments:
        row["duedate"] = _format_duedate(row.get("duedate"), course.timezone)

    context = {
        "request": request,
        "user": user,
        "course": course,
        "assignments": assignments,
        "auto_assignment_id": assignment_id,
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
    }
    return templates.TemplateResponse(
        request, "admin/analytics/assignmentoverview.html", context
    )


@router.post("/assignmentoverview/generate")
@instructor_role_required()
@with_course()
async def generate_assignmentoverview(
    request: Request,
    background_tasks: BackgroundTasks,
    user=Depends(auth_manager),
    course=None,
):
    """Kick off a background report for the chosen assignment."""
    body = await request.json()
    assignment_id = body.get("assignment_id")
    if not assignment_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="assignment_id is required",
        )

    task_id = str(uuid.uuid4())
    await _aset_task(_ao_task_key(task_id), {"status": "pending"})

    background_tasks.add_task(
        _build_assignment_report,
        task_id=task_id,
        assignment_id=int(assignment_id),
        course_name=course.course_name,
    )

    rslogger.info(
        f"Queued assignmentoverview task {task_id} for {course.course_name} "
        f"assignment_id={assignment_id}"
    )
    return JSONResponse(
        {"task_id": task_id, "status": "pending", "assignment_id": assignment_id}
    )


@router.get("/assignmentoverview/result/{task_id}")
@instructor_role_required()
async def get_assignmentoverview_result(
    task_id: str,
    request: Request,
    user=Depends(auth_manager),
):
    """Poll Redis for the status/result of an assignment report task."""
    payload = await _aget_task(_ao_task_key(task_id))
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found or expired",
        )
    return JSONResponse(payload)


@router.get("/assignmentoverview/csv/{task_id}")
@instructor_role_required()
@with_course()
async def download_assignmentoverview_csv(
    task_id: str,
    request: Request,
    user=Depends(auth_manager),
    course=None,
):
    """Stream the cached assignment report as a CSV download."""
    payload = await _aget_task(_ao_task_key(task_id))
    if payload is None or payload.get("status") != "complete":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found, not yet complete, or expired",
        )
    csv_content = await asyncio.to_thread(_to_csv, payload["data"], "")
    filename = f"assignment_report_{course.course_name}.csv"
    return StreamingResponse(
        iter([csv_content]),
        media_type="application/vnd.ms-excel",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


def _load_assignment_student_detail(
    sid: str,
    assignment_id: int,
    course,
    tz_offset_hours: float,
    extension_days: Optional[int],
) -> tuple:
    """Gather everything the per-student assignment drilldown renders.

    Blocking (pandas + psycopg2); call via ``asyncio.to_thread``. ``duedate`` is
    returned raw -- the caller formats it, since that needs the course timezone.
    ``assignment["deadline"]`` is this student's deadline: the due date plus
    their extension, as naive UTC, or None when the assignment has no due date.

    :return: ``(student, assignment, detail, total_score, questions)``
    :rtype: tuple
    :raises HTTPException: if the student does not exist, or the assignment
        does not exist in ``course``.
    """
    course_name = course.course_name
    student_row = pd.read_sql_query(
        """
        SELECT username, first_name, last_name, email
        FROM auth_user WHERE username = %(sid)s LIMIT 1
        """,
        engine,
        params={"sid": sid},
    )
    if student_row.empty:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Student '{sid}' not found",
        )
    student = student_row.iloc[0].to_dict()

    assignment_row = pd.read_sql_query(
        """
        SELECT id, name, duedate, points
        FROM assignments
        WHERE id = %(assignment_id)s AND course = %(course_id)s
        LIMIT 1
        """,
        engine,
        params={"assignment_id": assignment_id, "course_id": course.id},
    )
    if assignment_row.empty:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Assignment {assignment_id} not found",
        )
    assignment = assignment_row.iloc[0].to_dict()
    duedate = assignment.get("duedate")
    if duedate is None or pd.isna(duedate):
        assignment["deadline"] = None
    else:
        assignment["deadline"] = pd.Timestamp(duedate).to_pydatetime() + (
            datetime.timedelta(days=extension_days or 0)
        )

    detail = _build_assignment_student_detail(
        engine, assignment_id, course_name, sid, tz_offset_hours
    )

    # Total assignment grade from grades table
    total_grade_row = pd.read_sql_query(
        """
        SELECT g.score
        FROM grades g
        JOIN auth_user u ON u.id = g.auth_user
        WHERE u.username = %(sid)s AND g.assignment = %(assignment_id)s
        LIMIT 1
        """,
        engine,
        params={"sid": sid, "assignment_id": assignment_id},
    )
    total_score = None
    if not total_grade_row.empty:
        raw = total_grade_row.iloc[0]["score"]
        if raw is not None and pd.notna(raw):
            total_score = round(float(raw), 2)

    questions = _assignment_question_sources(assignment_id, course, sid)
    scores = {row["Question"]: row["Score"] for row in detail}
    comments = _question_grade_comments(
        course_name, sid, [q["name"] for q in questions]
    )
    deadline = assignment["deadline"]
    for q in questions:
        q["score"] = scores.get(q["name"], "")
        q["comment"] = comments.get(q["name"], "")
        last = _last_answer_time(course, sid, q) if deadline else None
        q["late"] = last is not None and last > deadline
        if q["answer_type"] in IFRAME_QUESTION_TYPES:
            q["splice_state"] = _splice_states(course, sid, q, deadline)

    return student, assignment, detail, total_score, questions


def _question_grade_comments(course_name: str, sid: str, div_ids: list) -> dict:
    """The instructor's comment on each of ``sid``'s question grades, by div_id.

    Bookkeeping words such as ``autograded`` are left out: they are not meant
    for a reader, and the grade dialog would otherwise offer them for editing.
    """
    if not div_ids:
        return {}
    rows = pd.read_sql_query(
        """
        SELECT div_id, comment FROM question_grades
        WHERE course_name = %(course_name)s AND sid = %(sid)s
          AND div_id = ANY(%(div_ids)s)
        """,
        engine,
        params={"course_name": course_name, "sid": sid, "div_ids": div_ids},
    )
    return {
        row.div_id: display_comment(row.comment) or ""
        for row in rows.itertuples(index=False)
    }


def _assignment_question_sources(assignment_id: int, course, sid: str) -> list:
    """The assignment's questions, in order, with the HTML to render each one.

    Readings are left out: they have no component to show an answer in. A
    selectquestion asks the server for the *viewer's* question, so it is
    replaced here by the question ``sid`` was actually shown.
    """
    rows = pd.read_sql_query(
        """
        SELECT q.name, q.question_type, q.htmlsrc, aq.points,
               sel.name AS selected_name, sel.htmlsrc AS selected_htmlsrc,
               sel.question_type AS selected_type
        FROM assignment_questions aq
        JOIN questions q ON q.id = aq.question_id
        LEFT JOIN selected_questions sq
          ON q.question_type = 'selectquestion'
         AND sq.selector_id = q.name AND sq.sid = %(sid)s
        LEFT JOIN LATERAL (
            SELECT name, htmlsrc, question_type FROM questions
            WHERE name = sq.selected_id
            ORDER BY base_course = %(base_course)s DESC
            LIMIT 1
        ) sel ON true
        WHERE aq.assignment_id = %(assignment_id)s
          AND q.question_type <> 'page'
        ORDER BY aq.sorting_priority
        """,
        engine,
        params={
            "assignment_id": assignment_id,
            "sid": sid,
            "base_course": course.base_course,
        },
    )
    questions = []
    for row in rows.itertuples(index=False):
        htmlsrc = row.htmlsrc
        selected = None
        answer_type = row.question_type
        if row.question_type == "selectquestion":
            # Not yet shown one: there is no answer to show.
            selected = row.selected_name
            htmlsrc = row.selected_htmlsrc
            answer_type = row.selected_type
        questions.append(
            {
                "name": row.name,
                "question_type": row.question_type,
                "selected": selected,
                "answer_type": answer_type,
                "points": None if pd.isna(row.points) else int(row.points),
                "htmlsrc": prepare_question_htmlsrc(htmlsrc, course),
            }
        )
    return questions


def _splice_states(course, sid: str, question: dict, deadline) -> dict:
    """``sid``'s saved state for an iframe (SPLICE) question.

    Returns ``{"latest": ..., "beforeDeadline": ...}``, each the stored state
    blob or None. The page hands it to the SPLICE wrapper so the activity
    replays the *student's* work; left to itself the wrapper asks the server
    for the logged-in user's state, which here is the instructor's.
    """
    params = {
        "sid": sid,
        "course_name": course.course_name,
        "div_id": question["selected"] or question["name"],
        "deadline": deadline,
    }

    def last_state(before_deadline: bool):
        cutoff = "AND timestamp <= %(deadline)s" if before_deadline else ""
        result = pd.read_sql_query(
            f"""
            SELECT answer::text FROM splice_answers
            WHERE sid = %(sid)s AND course_name = %(course_name)s
              AND div_id = %(div_id)s {cutoff}
            ORDER BY timestamp DESC, id DESC
            LIMIT 1
            """,
            engine,
            params=params,
        )
        if result.empty or result.iat[0, 0] is None:
            return None
        return json.loads(result.iat[0, 0])

    latest = last_state(False)
    before = last_state(True) if deadline is not None else latest
    return {"latest": latest, "beforeDeadline": before}


def _last_answer_time(course, sid: str, question: dict) -> Optional[datetime.datetime]:
    """When ``sid`` last submitted an answer to ``question``, as naive UTC.

    Read from the answer table, plus the code table for code questions, since
    ``user_interactions`` also counts activity that is not an answer. A type
    with no answer table (khanex, video, ...) falls back to it.
    """
    div_id = question["selected"] or question["name"]
    qtype = question["answer_type"]
    params = {
        "sid": sid,
        "course_name": course.course_name,
        "course_id": course.id,
        "div_id": div_id,
    }
    queries = []
    if qtype in QTYPE_TO_TABLE:
        # Table names come from a fixed map, never from the request.
        queries.append(f"""
            SELECT max(timestamp) FROM {QTYPE_TO_TABLE[qtype]}
            WHERE sid = %(sid)s AND course_name = %(course_name)s
              AND div_id = %(div_id)s
            """)
    if qtype in CODE_TABLE_TYPES:
        queries.append("""
            SELECT max(timestamp) FROM code
            WHERE sid = %(sid)s AND course_id = %(course_id)s
              AND acid = %(div_id)s
            """)
    if not queries:
        queries.append("""
            SELECT last_interaction FROM user_interactions
            WHERE sid = %(sid)s AND course_name = %(course_name)s
              AND div_id = %(div_id)s
            """)
    times = []
    for query in queries:
        result = pd.read_sql_query(query, engine, params=params)
        if not result.empty and pd.notna(result.iat[0, 0]):
            times.append(pd.Timestamp(result.iat[0, 0]).to_pydatetime())
    return max(times) if times else None


def _safe_webpack_imports(course) -> dict:
    """The book's webpack assets, which turn each question's HTML into a live
    component; a missing build degrades to unrendered questions, not an error.
    """
    try:
        return get_webpack_static_imports(course)
    except Exception as e:
        rslogger.warning(f"No webpack assets for {course.base_course}: {e}")
        return {"css": [], "js": []}


@router.get("/assignmentoverview/student", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_assignment_student_detail(
    request: Request,
    sid: str,
    assignment_id: int,
    user=Depends(auth_manager),
    course=None,
    RS_info: Optional[str] = Cookie(None),
):
    """Render the per-student drilldown for an assignment."""
    tz_offset_hours = 0.0
    if RS_info:
        try:
            tz_offset_hours = float(json.loads(RS_info).get("tz_offset", 0))
        except Exception:
            rslogger.warning("Could not parse RS_info cookie for tz_offset")

    exception = await fetch_deadline_exception(course.id, sid, assignment_id)
    student, assignment, detail, total_score, questions = await asyncio.to_thread(
        _load_assignment_student_detail,
        sid,
        assignment_id,
        course,
        tz_offset_hours,
        exception.duedate,
    )
    course_attrs = await fetch_all_course_attributes(course.id)
    assignment["duedate"] = _format_duedate(assignment.get("duedate"), course.timezone)

    context = {
        "request": request,
        "user": user,
        "course": course,
        "student": student,
        "assignment": assignment,
        "detail_json": json.dumps(detail),
        "total_score": total_score,
        "questions": questions,
        "extension_days": exception.duedate or 0,
        "wp_imports": _safe_webpack_imports(course),
        "latex_preamble": course_attrs.get("latex_macros", ""),
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
    }
    return templates.TemplateResponse(
        request, "admin/analytics/assignment_student_detail.html", context
    )


def _load_student_detail(sid: str, course, tz_offset_hours: float) -> tuple:
    """Gather everything the student drilldown page renders.

    Blocking (pandas + psycopg2); call via ``asyncio.to_thread``.

    :return: ``(student, data, answer_groups)``
    :rtype: tuple
    :raises HTTPException: if the student does not exist.
    """
    # Basic student info
    student_row = pd.read_sql_query(
        """
        select username, first_name, last_name, email
        from auth_user
        where username = %(sid)s
        limit 1
        """,
        engine,
        params={"sid": sid},
    )
    if student_row.empty:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Student '{sid}' not found",
        )
    student = student_row.iloc[0].to_dict()

    data = _build_student_detail(
        engine,
        course_name=course.course_name,
        base_course=course.base_course,
        sid=sid,
        tz_offset_hours=tz_offset_hours,
    )
    answer_groups = _student_answer_groups(course, sid, data["exercise_detail"])
    return student, data, answer_groups


def _student_answer_groups(course, sid: str, exercise_detail: list) -> list:
    """Every question ``sid`` has worked on in ``course``, with the HTML to
    render it, grouped by subchapter in book order.

    :return: ``[{"chapter", "subchapter", "questions": [...]}, ...]``, each
        question shaped like those of ``_assignment_question_sources`` plus
        the student's ``attempts`` and ``correct`` from ``exercise_detail``.
    """
    rows = pd.read_sql_query(
        """
        SELECT q.name, q.question_type, q.htmlsrc,
               coalesce(ch.chapter_name, q.chapter) AS chapter_name,
               coalesce(sc.sub_chapter_name, q.subchapter) AS subchapter_name,
               sel.name AS selected_name, sel.htmlsrc AS selected_htmlsrc,
               sel.question_type AS selected_type
        FROM (
            SELECT DISTINCT div_id FROM user_interactions
            WHERE sid = %(sid)s AND course_name = %(course_name)s
        ) ui
        JOIN questions q
          ON q.name = ui.div_id AND q.base_course = %(base_course)s
        LEFT JOIN LATERAL (
            SELECT id, chapter_name, chapter_num FROM chapters
            WHERE course_id = q.base_course AND chapter_label = q.chapter
            ORDER BY id LIMIT 1
        ) ch ON true
        LEFT JOIN LATERAL (
            SELECT sub_chapter_name, sub_chapter_num FROM sub_chapters
            WHERE chapter_id = ch.id AND sub_chapter_label = q.subchapter
            ORDER BY id LIMIT 1
        ) sc ON true
        LEFT JOIN selected_questions sq
          ON q.question_type = 'selectquestion'
         AND sq.selector_id = q.name AND sq.sid = %(sid)s
        LEFT JOIN LATERAL (
            SELECT name, htmlsrc, question_type FROM questions
            WHERE name = sq.selected_id
            ORDER BY base_course = %(base_course)s DESC
            LIMIT 1
        ) sel ON true
        WHERE q.question_type <> 'page'
        ORDER BY ch.chapter_num NULLS LAST, q.chapter,
                 sc.sub_chapter_num NULLS LAST, q.subchapter, q.id
        """,
        engine,
        params={
            "sid": sid,
            "course_name": course.course_name,
            "base_course": course.base_course,
        },
    )
    stats = {row["Exercise"]: row for row in exercise_detail}
    worked_on = set(rows["name"])
    groups = []
    for row in rows.itertuples(index=False):
        htmlsrc = row.htmlsrc
        selected = None
        answer_type = row.question_type
        if row.question_type == "selectquestion":
            if row.selected_name in worked_on:
                # Already listed under its own name and subchapter.
                continue
            # Not yet shown one: there is no answer to show.
            selected = row.selected_name
            htmlsrc = row.selected_htmlsrc
            answer_type = row.selected_type
        stat = stats.get(row.name, {})
        q = {
            "name": row.name,
            "question_type": row.question_type,
            "selected": selected,
            "answer_type": answer_type,
            "attempts": stat.get("Attempts", 0),
            "correct": stat.get("Correct", ""),
            "htmlsrc": prepare_question_htmlsrc(htmlsrc, course),
        }
        if answer_type in IFRAME_QUESTION_TYPES:
            q["splice_state"] = _splice_states(course, sid, q, None)
        key = (row.chapter_name, row.subchapter_name)
        if not groups or (groups[-1]["chapter"], groups[-1]["subchapter"]) != key:
            groups.append({"chapter": key[0], "subchapter": key[1], "questions": []})
        groups[-1]["questions"].append(q)
    return groups


@router.get("/student_detail", response_class=HTMLResponse)
@instructor_role_required()
@with_course()
async def get_student_detail(
    request: Request,
    sid: str,
    user=Depends(auth_manager),
    course=None,
    RS_info: Optional[str] = Cookie(None),
):
    """
    Render the student drilldown page.

    Queries are run synchronously (single-student data is manageable without
    a background task). Results are embedded directly in the rendered template.
    """
    tz_offset_hours = 0.0
    if RS_info:
        try:
            parsed_rs = json.loads(RS_info)
            tz_offset_hours = float(parsed_rs.get("tz_offset", 0))
        except Exception:
            rslogger.warning("Could not parse RS_info cookie for tz_offset")

    student, data, answer_groups = await asyncio.to_thread(
        _load_student_detail, sid, course, tz_offset_hours
    )
    course_attrs = await fetch_all_course_attributes(course.id)

    context = {
        "request": request,
        "user": user,
        "course": course,
        "student": student,
        "subchapter_summary_json": json.dumps(data["subchapter_summary"]),
        "exercise_detail_json": json.dumps(data["exercise_detail"]),
        "answer_groups": answer_groups,
        "wp_imports": _safe_webpack_imports(course),
        "latex_preamble": course_attrs.get("latex_macros", ""),
        "is_instructor": True,
        "student_page": False,
        "settings": settings,
    }
    return templates.TemplateResponse(
        request, "admin/analytics/student_detail.html", context
    )
