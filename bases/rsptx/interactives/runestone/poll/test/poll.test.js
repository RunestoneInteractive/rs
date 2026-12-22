// Tests for the Poll component. Note: deliberately NO jquery-globals import
// here -- poll must work without jQuery.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Poll from "../js/poll.js";
import RunestoneBase from "../../common/js/runestonebase.js";

const DIVID = "test_poll_1";

function makePoll({ results = "all" } = {}) {
    document.body.innerHTML = `
      <div class="runestone">
        <ul data-component="poll" id="${DIVID}" data-results="${results}">
          Which do you prefer?
          <li>Cats</li>
          <li>Dogs</li>
          <li><span class="process-math"><mjx-container aria-label="n squared">n2</mjx-container></span></li>
        </ul>
      </div>`;
    return new Poll({ orig: document.getElementById(DIVID) });
}

// What the server answers to getpollresults.
const pollResults = (over = {}) => ({
    detail: {
        total: 4,
        opt_counts: [1, 3, 0],
        div_id: DIVID,
        my_vote: -1,
        ...over,
    },
});

const answerWith = (body, delay = 0) =>
    vi.fn(
        () =>
            new Promise((resolve) =>
                setTimeout(() => resolve({ json: async () => body }), delay),
            ),
    );

const status = () => document.querySelector("[role=status]");
const choose = (index) =>
    document.querySelectorAll("input[type=radio]")[index].click();

beforeEach(() => {
    vi.useFakeTimers();
    window.componentMap = {};
    window.allComponents = [];
    localStorage.clear();
    vi.stubGlobal("eBookConfig", {
        ...window.eBookConfig,
        useRunestoneServices: true,
        isInstructor: false,
    });
    vi.spyOn(RunestoneBase.prototype, "logBookEvent").mockResolvedValue({});
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("poll announcements", () => {
    it("has an empty live region before any vote", () => {
        makePoll();
        expect(status().getAttribute("aria-live")).toBe("polite");
        expect(status().textContent).toBe("");
    });

    it("does not announce the results shown when the page loads", async () => {
        localStorage.setItem(DIVID, "true");
        vi.stubGlobal("fetch", answerWith(pollResults({ my_vote: 1 })));
        makePoll();
        await vi.advanceTimersByTimeAsync(2000);

        expect(document.querySelector(".poll-results").textContent).toContain(
            "4 responses",
        );
        expect(status().textContent).toBe("");
    });

    it("announces the vote and the results, naming each choice", async () => {
        vi.stubGlobal("fetch", answerWith(pollResults(), 20));
        makePoll();
        choose(1);
        await vi.advanceTimersByTimeAsync(1000);

        expect(status().textContent).toBe(
            "Thanks, your response has been recorded. Results: 4 responses. " +
                "Cats: 1 (25%). Dogs: 3 (75%). n squared: 0 (0%).",
        );
    });

    it("announces the vote alone when the results are not shown", async () => {
        makePoll({ results: "instructor" });
        choose(0);
        await vi.advanceTimersByTimeAsync(1000);

        expect(status().textContent).toBe(
            "Thanks, your response has been recorded",
        );
    });

    it("announces the vote when the results can't be loaded", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
        makePoll();
        choose(0);
        await vi.advanceTimersByTimeAsync(1000);

        expect(status().textContent).toBe(
            "Thanks, your response has been recorded",
        );
    });

    it("does not repeat the vote's message when the results come late", async () => {
        vi.stubGlobal("fetch", answerWith(pollResults(), 3000));
        makePoll();
        choose(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(status().textContent).toBe(
            "Thanks, your response has been recorded",
        );

        await vi.advanceTimersByTimeAsync(3000);
        expect(status().textContent).toMatch(/^Results: 4 responses\./);
    });

    it("announces once when several choices are voted for in a row", async () => {
        makePoll({ results: "instructor" });
        const spoken = [];
        const observer = new MutationObserver(() => {
            if (status().textContent) spoken.push(status().textContent);
        });
        observer.observe(status(), { childList: true });

        choose(0);
        await vi.advanceTimersByTimeAsync(200);
        choose(1);
        await vi.advanceTimersByTimeAsync(200);
        choose(2);
        await vi.advanceTimersByTimeAsync(1000);
        observer.disconnect();

        expect(spoken).toEqual(["Only your last response is recorded"]);
    });

    it("announces the same message again for a later vote", async () => {
        makePoll({ results: "instructor" });
        for (const index of [0, 1]) {
            choose(index);
            await vi.advanceTimersByTimeAsync(1000);
        }
        choose(2);
        expect(status().textContent).toBe("");
        await vi.advanceTimersByTimeAsync(1000);
        expect(status().textContent).toBe(
            "Only your last response is recorded",
        );
    });
});

describe("poll results after a vote", () => {
    const checked = () =>
        document.querySelector("input[type=radio]:checked").value;

    it("asks for the results only once the vote is saved", async () => {
        let save;
        RunestoneBase.prototype.logBookEvent.mockReturnValue(
            new Promise((resolve) => (save = resolve)),
        );
        makePoll();
        await vi.advanceTimersByTimeAsync(100);
        const fetchResults = answerWith(pollResults({ my_vote: 1 }));
        vi.stubGlobal("fetch", fetchResults);

        choose(1);
        await vi.advanceTimersByTimeAsync(100);
        expect(fetchResults).not.toHaveBeenCalled();

        save({});
        await vi.advanceTimersByTimeAsync(100);
        expect(fetchResults).toHaveBeenCalledTimes(1);
        expect(document.querySelector(".poll-results").textContent).toContain(
            "4 responses",
        );
    });

    it("ignores the results of an earlier vote", async () => {
        makePoll();
        await vi.advanceTimersByTimeAsync(100);
        vi.stubGlobal("fetch", answerWith(pollResults({ my_vote: 0 }), 300));
        choose(0);
        await vi.advanceTimersByTimeAsync(100);
        vi.stubGlobal(
            "fetch",
            answerWith(pollResults({ my_vote: 1, total: 5 }), 1000),
        );
        choose(1);

        // The first vote's results have arrived by now, the second's have not.
        await vi.advanceTimersByTimeAsync(800);
        expect(checked()).toBe("1");
        expect(status().textContent).toBe(
            "Only your last response is recorded",
        );

        await vi.advanceTimersByTimeAsync(1000);
        expect(checked()).toBe("1");
        expect(status().textContent).toMatch(/^Results: 5 responses\./);
    });
});
