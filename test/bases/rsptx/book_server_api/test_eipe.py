"""
Tests for the Explain in Plain English code-generation endpoint.

No database and no LLM: the course, token, question and useinfo lookups are
replaced on the router module, and the LLM client is a stub.
"""

import json
from types import SimpleNamespace

import httpx
import pytest

from rsptx.auth.session import get_optional_user
from rsptx.book_server_api.main import app
from rsptx.book_server_api.routers import eipe

# This module touches no session-scoped fixture; see test_rsproxy.py for why
# it must still run on the session loop.
pytestmark = pytest.mark.asyncio(loop_scope="session")

MAX_SRC = '<textarea data-lang="python">\ndef biggest(nums):\n    best = nums[0]\n    for n in nums:\n        if n > best:\n            best = n\n    return best\n====\nimport unittest\n</textarea>'


def book_client() -> httpx.AsyncClient:
    # a helper, not a fixture: see test_rsproxy.book_client
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    )


SUMMARY = json.dumps({"level": "summary", "steps": []})


class FakeToken:
    """
    An LLMToken whose client records each request. Code requests get
    ``reply``; level requests (the ones asking for JSON) get ``level``.
    Either can be an exception to raise.
    """

    def __init__(
        self,
        reply="```python\ndef func(nums):\n    return max(nums)\n```",
        level=SUMMARY,
    ):
        self.reply = reply
        self.level = level
        self.requests = []

    @property
    def code_requests(self):
        return [r for r in self.requests if "response_format" not in r]

    @property
    def level_requests(self):
        return [r for r in self.requests if "response_format" in r]

    def request_params(self, **params):
        return {"model": "gpt-4.1-mini", **params}

    def async_client(self, **options):
        token = self

        class Completions:
            async def create(self, **request):
                token.requests.append(request)
                reply = token.level if "response_format" in request else token.reply
                if isinstance(reply, Exception):
                    raise reply
                message = SimpleNamespace(content=reply)
                return SimpleNamespace(choices=[SimpleNamespace(message=message)])

        class Client:
            chat = SimpleNamespace(completions=Completions())

            async def __aenter__(self):
                return self

            async def __aexit__(self, *exc):
                return False

        return Client()


@pytest.fixture
def env(monkeypatch):
    """A logged-in student in course ``demo`` with a token and the question
    ``biggest_q``; returns the pieces tests inspect."""
    state = SimpleNamespace(
        token=FakeToken(),
        logged=[],
        token_course_ids=[],
        user=SimpleNamespace(username="student1", course_name="demo"),
    )

    async def fetch_course(name):
        if name != "demo":
            raise AttributeError(name)
        return SimpleNamespace(id=7, base_course="book")

    async def fetch_llm_token(course_id, feature=None):
        state.token_course_ids.append(course_id)
        return state.token

    async def find_question(name, basecourse):
        if name == "biggest_q":
            return SimpleNamespace(htmlsrc=MAX_SRC, question_json=None)
        return None

    async def create_useinfo_entry(entry):
        state.logged.append(entry)

    monkeypatch.setattr(eipe, "fetch_course", fetch_course)
    monkeypatch.setattr(eipe, "fetch_llm_token", fetch_llm_token)
    monkeypatch.setattr(eipe, "find_question", find_question)
    monkeypatch.setattr(eipe, "create_useinfo_entry", create_useinfo_entry)
    app.dependency_overrides[get_optional_user] = lambda: state.user
    yield state
    app.dependency_overrides.pop(get_optional_user, None)


async def post(explanation, problem_id="biggest_q"):
    async with book_client() as client:
        return await client.post(
            "/eipe/generate",
            json={"problem_id": problem_id, "explanation": explanation},
        )


# check_explanation and friends
# =============================
@pytest.mark.parametrize(
    "explanation",
    [
        "",
        "x" * 251,
        "   ",
    ],
)
async def test_check_explanation_rejects(explanation):
    assert eipe.check_explanation(explanation)


async def test_check_explanation_accepts_up_to_the_limit():
    assert eipe.check_explanation("Returns the largest number in the list.") is None
    assert eipe.check_explanation("x" * eipe.MAX_EXPLANATION_CHARS) is None


async def test_restore_name():
    code = "def func(n):\n    if n < 2:\n        return n\n    return func (n - 1)"
    assert eipe.restore_name(code, "count") == (
        "def count(n):\n    if n < 2:\n        return n\n    return count (n - 1)"
    )
    # the name itself is renamed, not other words that start the same way
    assert eipe.restore_name("functions = 1\nfunc_x = func", "g") == (
        "functions = 1\nfunc_x = g"
    )


async def test_restore_name_leaves_strings_and_attributes():
    code = (
        "def func(items):\n"
        "    # func( in a comment\n"
        "    label = 'func('\n"
        "    return list(map(func, items)), obj.func(1), label\n"
    )
    assert eipe.restore_name(code, "echo") == (
        "def echo(items):\n"
        "    # func( in a comment\n"
        "    label = 'func('\n"
        "    return list(map(echo, items)), obj.func(1), label\n"
    )


async def test_function_header_keeps_nested_defaults():
    code = "def f(xs=(1, 2), limit=3, *, key=max):\n    return xs\n"
    assert eipe.function_header(code) == ("f", "xs=(1, 2), limit=3, *, key=max")
    # starter code that doesn't parse still gets a header
    assert eipe.function_header("def g(a, b):\n    # write code here\n") == (
        "g",
        "a, b",
    )


async def test_function_header_and_fences():
    assert eipe.function_header("import x\ndef f(a, b=2):\n  pass") == ("f", "a, b=2")
    assert eipe.function_header("print(1)") is None
    assert eipe.strip_code_fences("```python\ndef f():\n  pass\n```") == (
        "def f():\n  pass"
    )
    assert eipe.strip_code_fences("def f(): pass") == "def f(): pass"


# The endpoint
# ============
async def test_generates_code_with_the_questions_header(env):
    response = await post("Returns the largest number in the list.")

    assert response.status_code == 200
    assert response.json() == {
        "status": "generated",
        "code": "def biggest(nums):\n    return max(nums)",
        "level": "summary",
        "steps": [],
    }
    (request,) = env.token.code_requests
    assert request["temperature"] == 0
    assert request["messages"][0]["content"] == eipe.SYSTEM_PROMPT
    assert request["messages"][1]["content"] == (
        "Generate a function `def func(nums):` "
        "that Returns the largest number in the list."
    )
    # the real name would give the answer away
    assert "biggest" not in str(request["messages"])
    (entry,) = env.logged
    assert (entry.sid, entry.event, entry.div_id, entry.course_id) == (
        "student1",
        "eipe_generate",
        "biggest_q",
        "demo",
    )
    assert json.loads(entry.act)["code"] == "def biggest(nums):\n    return max(nums)"


async def test_padding_cannot_get_past_the_limit(env):
    response = await post("Returns the largest." + " " * 100_000)
    assert response.json()["status"] == "generated"
    (entry,) = env.logged
    assert json.loads(entry.act)["explanation"] == "Returns the largest."


async def test_uses_the_users_own_course_token(env):
    # a course in the query string is ignored
    async with book_client() as client:
        await client.post(
            "/eipe/generate?course=other",
            json={"problem_id": "biggest_q", "explanation": "Returns the largest."},
        )
    assert env.token_course_ids == [7]


async def test_logged_out(env):
    env.user = None
    app.dependency_overrides[get_optional_user] = lambda: None
    response = await post("Returns the largest number.")
    assert response.status_code == 401
    assert env.token.requests == []


async def test_rejected_explanation_skips_the_llm(env):
    response = await post("x" * 251)
    assert response.json()["status"] == "rejected"
    assert env.token.requests == []
    assert env.logged == []


async def test_course_without_token(env, monkeypatch):
    async def no_token(course_id, feature=None):
        return None

    monkeypatch.setattr(eipe, "fetch_llm_token", no_token)
    response = await post("Returns the largest number.")
    assert response.status_code == 400
    assert "token" in response.json()["detail"]


async def test_unknown_question(env):
    response = await post("Returns the largest number.", problem_id="nope")
    assert response.status_code == 400
    assert env.token.requests == []


async def test_llm_failure_is_a_friendly_error(env):
    env.token.reply = RuntimeError("Portkey Error: Invalid API Key")
    response = await post("Returns the largest number.")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "error"
    assert "Portkey" not in body["message"]
    assert env.logged == []


# Line-by-line explanations
# =========================
NARRATION = json.dumps(
    {
        "level": "line_by_line",
        "steps": [
            {"text": "sets best to the first", "code": "best = nums[0]"},
            {"text": "loops through nums", "code": "for n in nums:"},
            {"text": "", "code": "if n > best:"},
            "not a step",
            {"text": "returns best", "code": "return best"},
        ],
    }
)


async def test_parse_level():
    assert eipe.parse_level(SUMMARY) == ("summary", [])
    # a summary never carries steps
    assert eipe.parse_level('{"level": "summary", "steps": [{"text": "x"}]}') == (
        "summary",
        [],
    )
    level, steps = eipe.parse_level(NARRATION)
    assert level == "line_by_line"
    # empty and malformed steps are dropped
    assert [s["text"] for s in steps] == [
        "sets best to the first",
        "loops through nums",
        "returns best",
    ]
    assert eipe.parse_level('{"level": "relational"}') == (None, [])
    assert eipe.parse_level("[1, 2]") == (None, [])


async def test_flags_a_line_by_line_explanation(env):
    env.token.level = NARRATION
    explanation = "sets best to the first, loops through nums, returns best"
    body = (await post(explanation)).json()
    assert body["status"] == "generated"
    assert body["level"] == "line_by_line"
    assert body["steps"][0] == {
        "text": "sets best to the first",
        "code": "best = nums[0]",
    }
    (request,) = env.token.level_requests
    assert request["temperature"] == 0
    # the last system message holds this question's code, then the explanation
    assert "best = nums[0]" in request["messages"][-2]["content"]
    assert request["messages"][-1]["content"] == f"Explanation: {explanation}"
    (entry,) = env.logged
    logged = json.loads(entry.act)
    assert logged["level"] == "line_by_line"
    assert len(logged["steps"]) == 3


async def test_level_examples_are_well_formed():
    for code, explanation, answer in eipe.LEVEL_EXAMPLES:
        assert answer["level"] in eipe.LEVELS
        assert eipe.parse_level(json.dumps(answer)) == (
            answer["level"],
            answer["steps"],
        )
        # each narrated step quotes the explanation and the code
        for step in answer["steps"]:
            assert step["text"] in explanation
            for line in step["code"].splitlines():
                assert line.strip() in code


async def test_judging_failure_still_returns_code(env):
    env.token.level = RuntimeError("timeout")
    body = (await post("Returns the largest number.")).json()
    assert body["status"] == "generated"
    assert body["level"] is None
    assert body["steps"] == []


async def test_judging_bad_json_still_returns_code(env):
    env.token.level = "not json"
    body = (await post("Returns the largest number.")).json()
    assert (body["status"], body["level"]) == ("generated", None)
