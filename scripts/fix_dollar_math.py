#!/usr/bin/env python
"""Rewrite ``$...$`` inline math as ``\\(...\\)`` in instructor-written questions.

PreTeXt books only use ``\\( ... \\)`` for inline math, and #1741 drops ``$`` as an
inline delimiter from the MathJax configs used by the assignment builder preview
and by doAssignment, so that text like "costs $5 and $10" is no longer typeset.
Questions that still delimit math with single dollars would then show the
dollar signs.  They come in two kinds:

* TipTap spans saved before the editor switched to bracket delimiters (#1155):
  ``<span data-type="inlineMath" data-latex="x^2">$x^2$</span>``.  The editor
  now writes ``\\(x^2\\)`` as the span text, so these become exactly what a new
  save would produce.
* Raw ``$...$`` typed into the text.  A ``$`` starts math only when the next
  character is not a space, and ends it only when the previous character is not
  a space or backslash and the next is not a digit (pandoc's rule), so currency
  like "$5 and $10" is left alone; a ``$`` followed by a quote is not math either.  Math may not cross a tag or a line break.

``$$...$$`` display math is left alone: MathJax still accepts it.  So is anything
inside ``<code>``, ``<pre>``, ``<textarea>`` and non-JSON ``<script>``/``<style>``,
and any FITB answer regex.  Both ``htmlsrc`` and ``question_json`` are rewritten;
HTML inside JSON strings (FITB ``problemHtml``, feedback, choices) is handled in
its JSON-escaped form so the rest of the document is left byte-for-byte intact.
Only ``from_source = 'F'`` questions are touched: book questions are rebuilt from
their source.  The ``question`` column (legacy RST source) is not changed.

It is a dry run unless ``--apply`` is given.

    uv run python scripts/fix_dollar_math.py                     # report
    uv run python scripts/fix_dollar_math.py --base-course ula   # one course
    uv run python scripts/fix_dollar_math.py --apply             # write

``--apply`` first saves the old ``htmlsrc`` and ``question_json`` of every
changed row to a JSON backup file, then updates them all in one transaction.

The database is taken from ``--dburl``, else from the usual Runestone settings
(``SERVER_CONFIG`` picking between ``DBURL``/``DEV_DBURL``/``TEST_DBURL``).
"""

import argparse
import datetime
import json
import re
import sys
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import create_engine, text

# Question types whose text is code, where $ is not math.  Same list as the
# counting query used to size this fix.
CODE_TYPES = (
    "activecode",
    "actex",
    "datafile",
    "codelens",
    "parsonsprob",
    "hparsons",
    "webwork",
    "splice",
    "doenet",
    "iframe",
)

# JSON keys whose string values are never prose: FITB answer patterns end in
# ``$`` anchors, and the rest are answers, ids or settings.
SKIP_KEYS = {
    "regex",
    "regexPattern",
    "regexFlags",
    "exactMatch",
    "numberMin",
    "numberMax",
    "graderType",
    "id",
    "name",
    "blankNames",
}

# Elements whose content is not prose.
SKIP_ELEMENTS = {"code", "pre", "kbd", "samp", "tt", "script", "style", "textarea"}

# A real tag, or one that has been HTML-escaped (PreTeXt FITB problemHtml).
TAG_RE = re.compile(r"(<[^<>]*>|&lt;/?[a-zA-Z][^<>]*?&gt;)")
TAG_NAME_RE = re.compile(r"^(?:<|&lt;)(/?)\s*([a-zA-Z][a-zA-Z0-9]*)")
SELF_CLOSING_RE = re.compile(r"/\s*(?:>|&gt;)$")

INLINE_MATH_SPAN_RE = re.compile(r'data-type=\\?"inlineMath\\?"')
DISPLAY_SPAN_RE = re.compile(r'data-display=\\?"yes\\?"')
TIPTAP_TEXT_RE = re.compile(r"^\$(?!\$)(?P<body>.*?)(?<!\$)\$$", re.DOTALL)

# The character after the opening $ may not be a quote or an entity either, so
# "what does '$' do? ... an actual '$'" is not math.
RAW_MATH_RE = re.compile(
    r"(?<![$\\])\$(?P<body>[^$\s'\"\u2018\u2019\u201c\u201d&](?:[^$<\n]*[^$\s\\])?)\$(?![$0-9])"
)

JSON_STRING_RE = re.compile(r'"(?:[^"\\]|\\.)*"', re.DOTALL)
JSON_SCRIPT_RE = re.compile(
    r'(<script\b[^>]*type="application/json"[^>]*>)(.*?)(</script>)',
    re.DOTALL | re.IGNORECASE,
)


class Change:
    """One rewritten math expression, for the report."""

    def __init__(self, kind: str, old: str, new: str, escaped: bool):
        self.kind = kind
        # Report JSON-escaped text as it reads, \\( as \(.
        self.old = _unescape(old) if escaped else old
        self.new = _unescape(new) if escaped else new


def _unescape(fragment: str) -> str:
    try:
        return json.loads('"' + fragment + '"')
    except ValueError:
        return fragment


def _json_body_ok(body: str) -> bool:
    """In JSON-escaped text, reject math that spans an escaped newline."""
    try:
        decoded = json.loads('"' + body + '"')
    except ValueError:
        return False
    return "\n" not in decoded


def _wrap(body: str, escaped: bool) -> str:
    slash = "\\\\" if escaped else "\\"
    return f"{slash}({body}{slash})"


def fix_html(html: str, escaped: bool, changes: List[Change]) -> str:
    """Rewrite inline ``$`` math in the text of an HTML fragment.

    ``escaped`` means the fragment is the body of a JSON string: a backslash is
    written ``\\\\`` and a quote ``\\"``.
    """
    parts = TAG_RE.split(html)
    skip_depth = 0
    tiptap_text_next = False
    out = []
    for index, part in enumerate(parts):
        if index % 2 == 1:  # a tag
            out.append(part)
            match = TAG_NAME_RE.match(part)
            tiptap_text_next = False
            if not match:
                continue
            closing, name = match.group(1), match.group(2).lower()
            if name in SKIP_ELEMENTS and not SELF_CLOSING_RE.search(part):
                skip_depth += -1 if closing else 1
                skip_depth = max(skip_depth, 0)
            if (
                not closing
                and name == "span"
                and INLINE_MATH_SPAN_RE.search(part)
                and not DISPLAY_SPAN_RE.search(part)
            ):
                tiptap_text_next = True
            continue

        if skip_depth or not part:
            out.append(part)
            continue

        if tiptap_text_next:
            tiptap_text_next = False
            match = TIPTAP_TEXT_RE.match(part)
            if match:
                new = _wrap(match.group("body"), escaped)
                changes.append(Change("tiptap", part, new, escaped))
                out.append(new)
                continue

        def replace(match: re.Match) -> str:
            body = match.group("body")
            if escaped and not _json_body_ok(body):
                return match.group(0)
            new = _wrap(body, escaped)
            changes.append(Change("raw", match.group(0), new, escaped))
            return new

        out.append(RAW_MATH_RE.sub(replace, part))
    return "".join(out)


def fix_json_text(source: str, changes: List[Change]) -> str:
    """Rewrite math in the string values of a JSON document, in place.

    Works on the text rather than parsing and re-serializing, so whitespace,
    key order and escaping are kept exactly.
    """
    out = []
    pos = 0
    last_key: Optional[str] = None
    for match in JSON_STRING_RE.finditer(source):
        out.append(source[pos : match.start()])
        token = match.group(0)
        pos = match.end()
        is_key = source[pos:].lstrip().startswith(":")
        if is_key:
            try:
                last_key = json.loads(token)
            except ValueError:
                last_key = None
            out.append(token)
            continue
        if last_key in SKIP_KEYS or "$" not in token:
            out.append(token)
            continue
        out.append('"' + fix_html(token[1:-1], escaped=True, changes=changes) + '"')
    out.append(source[pos:])
    return "".join(out)


def fix_htmlsrc(htmlsrc: str, changes: List[Change]) -> str:
    """Rewrite the HTML, and any JSON islands in it, of a question's htmlsrc."""
    out = []
    pos = 0
    for match in JSON_SCRIPT_RE.finditer(htmlsrc):
        out.append(fix_html(htmlsrc[pos : match.start()], False, changes))
        out.append(match.group(1))
        out.append(fix_json_text(match.group(2), changes))
        out.append(match.group(3))
        pos = match.end()
    out.append(fix_html(htmlsrc[pos:], False, changes))
    return "".join(out)


def check_json_islands(htmlsrc: str) -> bool:
    """Every JSON island in the rewritten htmlsrc must still parse."""
    for match in JSON_SCRIPT_RE.finditer(htmlsrc):
        try:
            json.loads(match.group(2))
        except ValueError:
            return False
    return True


def evaluate(row) -> Tuple[Optional[str], Optional[str], List[Tuple[str, Change]], str]:
    """Return (new_htmlsrc, new_question_json, changes, problem) for one row.

    A ``None`` new value means that column is unchanged.  ``problem`` is empty
    unless the rewrite would leave invalid JSON, in which case nothing is
    written for the row.
    """
    changes: List[Tuple[str, Change]] = []

    new_htmlsrc = None
    if row.htmlsrc and "$" in row.htmlsrc:
        found: List[Change] = []
        candidate = fix_htmlsrc(row.htmlsrc, found)
        if candidate != row.htmlsrc:
            if not check_json_islands(candidate):
                return None, None, [], "htmlsrc JSON would not parse"
            new_htmlsrc = candidate
            changes += [("htmlsrc", c) for c in found]

    new_question_json = None
    if row.question_json_text and "$" in row.question_json_text:
        found = []
        candidate = fix_json_text(row.question_json_text, found)
        if candidate != row.question_json_text:
            try:
                json.loads(candidate)
            except ValueError:
                return None, None, [], "question_json would not parse"
            new_question_json = candidate
            changes += [("question_json", c) for c in found]

    return new_htmlsrc, new_question_json, changes, ""


# -----------------------------------------------------------------------------
def resolve_dburl(explicit: Optional[str]) -> str:
    if explicit:
        return explicit
    try:
        from rsptx.configuration import settings
    except ImportError:
        sys.exit(
            "Could not import rsptx.configuration; pass --dburl explicitly "
            "(e.g. --dburl postgresql://user:pw@host/dbname)."
        )
    url = settings._sync_database_url
    if not url:
        sys.exit("No database URL configured; pass --dburl explicitly.")
    return url


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="write the rewritten questions; without this the script only reports",
    )
    parser.add_argument("--dburl", help="database URL (default: Runestone settings)")
    parser.add_argument("--base-course", help="only questions in this base course")
    parser.add_argument("--id", type=int, help="only the question with this id")
    parser.add_argument(
        "--quiet",
        action="store_true",
        help="print only the per-course summary, not each change",
    )
    parser.add_argument(
        "--backup",
        help="where --apply saves the old values "
        "(default: dollar_math_backup_<timestamp>.json)",
    )
    args = parser.parse_args()

    engine = create_engine(resolve_dburl(args.dburl))

    placeholders = ", ".join(f":t{i}" for i in range(len(CODE_TYPES)))
    query = (
        "select id, name, base_course, question_type, htmlsrc, "
        "question_json::text as question_json_text from questions "
        f"where from_source = 'F' and question_type not in ({placeholders}) "
        "and (htmlsrc like '%$%' or question_json::text like '%$%')"
    )
    params: Dict[str, Any] = {f"t{i}": t for i, t in enumerate(CODE_TYPES)}
    if args.base_course:
        query += " and base_course = :base_course"
        params["base_course"] = args.base_course
    if args.id:
        query += " and id = :id"
        params["id"] = args.id
    query += " order by base_course, id"

    with engine.connect() as conn:
        rows = conn.execute(text(query), params).fetchall()

    to_write = []
    problems = []
    per_course: Dict[str, Dict[str, int]] = {}
    for row in rows:
        new_htmlsrc, new_question_json, changes, problem = evaluate(row)
        if problem:
            problems.append((row, problem))
            continue
        if not changes:
            continue
        to_write.append((row, new_htmlsrc, new_question_json))
        tally = per_course.setdefault(
            row.base_course, {"questions": 0, "tiptap": 0, "raw": 0}
        )
        tally["questions"] += 1
        for _field, change in changes:
            tally[change.kind] += 1

        if not args.quiet:
            print(f"\n#{row.id} {row.name} ({row.base_course}, {row.question_type})")
            for field, change in changes:
                print(f"  {field:<13} {change.kind:<6} {change.old}  ->  {change.new}")

    print(f"\nquestions examined: {len(rows)}")
    if per_course:
        print(f"\n{'base_course':<24}{'questions':>10}{'tiptap':>8}{'raw':>6}")
        for course in sorted(per_course):
            t = per_course[course]
            print(f"{course:<24}{t['questions']:>10}{t['tiptap']:>8}{t['raw']:>6}")
        print(
            f"{'total':<24}{len(to_write):>10}"
            f"{sum(t['tiptap'] for t in per_course.values()):>8}"
            f"{sum(t['raw'] for t in per_course.values()):>6}"
        )
        print("(tiptap/raw count expressions, in htmlsrc and question_json both)")
    for row, problem in problems:
        print(f"SKIPPED #{row.id} {row.name} ({row.base_course}): {problem}")

    if not to_write:
        print("\nNothing to rewrite.")
        return 0

    if not args.apply:
        print(
            f"\nDry run: {len(to_write)} question(s) would be rewritten. "
            "Re-run with --apply to write them."
        )
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path = args.backup or f"dollar_math_backup_{stamp}.json"
    with open(backup_path, "w") as backup:
        json.dump(
            [
                {
                    "id": row.id,
                    "htmlsrc": row.htmlsrc,
                    "question_json": row.question_json_text,
                }
                for row, _h, _q in to_write
            ],
            backup,
        )
    print(f"\nBacked up {len(to_write)} question(s) to {backup_path}")

    with engine.begin() as conn:
        for row, new_htmlsrc, new_question_json in to_write:
            if new_htmlsrc is not None:
                conn.execute(
                    text("update questions set htmlsrc = :v where id = :id"),
                    {"v": new_htmlsrc, "id": row.id},
                )
            if new_question_json is not None:
                conn.execute(
                    text(
                        "update questions set question_json = cast(:v as json) "
                        "where id = :id"
                    ),
                    {"v": new_question_json, "id": row.id},
                )
    print(f"Rewrote {len(to_write)} question(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
