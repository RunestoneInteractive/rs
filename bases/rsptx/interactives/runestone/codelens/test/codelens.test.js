// Tests for the vendored codelens visualizer. vitest.config.js stubs the bundle
// out of imports (it is sloppy-mode code), so read and evaluate it here instead.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import "../../../test-support/jquery-globals.js";

const CODE = `public class Demo {
    public static int doubleIt(int n) {
        n = n * 2;
        return n;
    }
    public static void main(String[] args) {
        int score = 3;
        score = doubleIt(score);
    }
}`;

function frame(name, id, locals, isCurrent) {
    return {
        func_name: name,
        encoded_locals: locals,
        ordered_varnames: Object.keys(locals),
        parent_frame_id_list: [],
        is_highlighted: isCurrent,
        is_zombie: false,
        is_parent: false,
        unique_hash: String(id),
        frame_id: id,
    };
}

function step(event, line, stack, extra = {}) {
    return {
        stdout: "",
        event,
        line,
        stack_to_render: stack,
        globals: {},
        ordered_globals: [],
        func_name: "",
        heap: {},
        ...extra,
    };
}

// The Java backend lists the current frame first and numbers frames in that order.
function currentFirstTrace() {
    return {
        code: CODE,
        trace: [
            step("step_line", 8, [frame("main:8", 1, { score: 3 }, true)]),
            step(
                "step_line",
                4,
                [
                    frame("doubleIt:4", 2, { n: 6 }, true),
                    frame("main:8", 3, { score: 3 }, false),
                ],
                {
                    question: {
                        text: "What will doubleIt return?",
                        correct: "current_frame.n",
                    },
                },
            ),
            step("return", 4, [
                frame("doubleIt:4", 4, { n: 6, __return__: 6 }, true),
                frame("main:8", 5, { score: 3 }, false),
            ]),
            step("step_line", 9, [frame("main:9", 6, { score: 6 }, true)]),
        ],
    };
}

// The same trace with the stacks already growing down, as in issue #1759.
function currentLastTrace() {
    const data = currentFirstTrace();
    data.trace.forEach((s) => s.stack_to_render.reverse());
    return data;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function render(data) {
    document.body.innerHTML = '<div class="pytutorVisualizer" id="lens"></div>';
    return window.addVisualizerToPage(data, "lens", {
        startingInstruction: 0,
        editCodeBaseURL: null,
        hideCode: false,
        lang: "java",
    });
}

async function answerQuestion(vis, answer) {
    vis.stepForward();
    vis.stepForward(); // the question on step 1 is asked when leaving it
    await tick();
    vis.answerInput.value = answer;
    vis.questionSubBtn.click();
    await tick();
    return vis.feedbackDiv.textContent;
}

beforeAll(() => {
    const bundle = path.resolve(__dirname, "../js/pytutor-embed.bundle.js");
    (0, eval)(readFileSync(bundle, "utf8"));
});

beforeEach(() => {
    document.body.innerHTML = "";
});

describe("Java call stacks", () => {
    for (const [name, makeTrace] of [
        ["current frame first", currentFirstTrace],
        ["current frame last", currentLastTrace],
    ]) {
        it(`grades current_frame answers (${name})`, async () => {
            const vis = render(makeTrace());
            expect(await answerQuestion(vis, "6")).toContain("Correct.");
        });

        it(`orders the stack with the current frame last (${name})`, () => {
            const vis = render(makeTrace());
            const names = vis.curTrace[1].stack_to_render.map(
                (f) => f.func_name,
            );
            expect(names).toEqual(["main:8", "doubleIt:4"]);
        });
    }

    it("keeps the order when the same trace is rendered twice", async () => {
        const data = currentFirstTrace();
        render(data);
        const vis = render(data);
        expect(await answerQuestion(vis, "6")).toContain("Correct.");
    });

    it("still rejects a wrong answer", async () => {
        const vis = render(currentLastTrace());
        expect(await answerQuestion(vis, "3")).toContain("Try again.");
    });
});
