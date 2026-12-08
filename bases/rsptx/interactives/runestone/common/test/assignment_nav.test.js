/**
 * Tests for the reading-assignment banner that book pages show while a student
 * is working through a reading assignment.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { addReadingList } from "../js/assignment-nav.js";

const KEY = "currentAssignmentInfo_test_course";
const INFO = {
    id: 7,
    name: "Week 1 reading",
    readingNames: ["Alpha", "Beta", "Gamma"],
    questions: ["q1"],
};

function sphinxPage(path, extra = "") {
    document.body.className = "";
    document.body.innerHTML = `<div id="main-content"><p id="body-text">text</p>${extra}</div>`;
    window.history.replaceState({}, "", path);
}

function ptxPage(path, extra = "") {
    document.body.className = "pretext";
    document.body.innerHTML = `<div id="ptx-content"><p id="body-text">text</p>${extra}</div><div id="scprogresscontainer"></div>`;
    window.history.replaceState({}, "", path);
}

const top = () => document.querySelector(".top-assignment-nav");
const bottom = () => document.querySelector(".bottom-assignment-nav");

describe("addReadingList", () => {
    beforeEach(() => {
        localStorage.setItem(KEY, JSON.stringify(INFO));
        window.componentMap = {};
    });
    afterEach(() => {
        localStorage.clear();
        delete eBookConfig.readings;
        document.body.className = "";
    });

    it("does nothing without an active assignment", () => {
        localStorage.clear();
        eBookConfig.readings = ["ch1/a.html"];
        sphinxPage("/ns/books/published/bk/ch1/a.html");
        addReadingList();
        expect(top()).toBeNull();
    });

    it("links back and forward from a middle reading", () => {
        eBookConfig.readings = ["ch1/a.html", "ch1/b.html", "ch2/c.html"];
        sphinxPage("/ns/books/published/bk/ch1/b.html");
        addReadingList();

        const main = document.getElementById("main-content");
        expect(main.firstElementChild.contains(top())).toBe(true);
        expect(main.lastElementChild.contains(bottom())).toBe(true);

        const assignmentLink = top().querySelector("a");
        expect(assignmentLink.getAttribute("href")).toBe(
            "/assignment/student/doAssignment?assignment_id=7",
        );
        const back = top().querySelectorAll("a")[1];
        expect(back.getAttribute("href")).toBe(
            "/ns/books/published/bk/ch1/a.html",
        );
        expect(back.textContent).toBe("Back to page 1 of 3: Alpha.");
        const next = bottom().querySelectorAll("a")[1];
        expect(next.getAttribute("href")).toBe(
            "/ns/books/published/bk/ch2/c.html",
        );
        expect(next.textContent).toBe("Continue to page 3 of 3: Gamma");
    });

    it("says the last reading is the last", () => {
        eBookConfig.readings = ["ch1/a.html", "ch1/b.html", "ch2/c.html"];
        sphinxPage("/ns/books/published/bk/ch2/c.html");
        addReadingList();
        expect(bottom().textContent).toContain("Page 3 of 3: Gamma");
    });

    it("uses bare page names in a PreTeXt book", () => {
        eBookConfig.readings = ["bk/a.html", "bk/b.html", "bk/c.html"];
        ptxPage("/ns/books/published/bk/a.html");
        addReadingList();

        expect(
            document
                .getElementById("ptx-content")
                .firstElementChild.contains(top()),
        ).toBe(true);
        expect(
            document.getElementById("scprogresscontainer").contains(bottom()),
        ).toBe(true);
        expect(top().textContent).toContain("Page 1 of 3.");
        expect(bottom().querySelectorAll("a")[1].getAttribute("href")).toBe(
            "/ns/books/published/bk/b.html",
        );
    });

    it("notices a page outside the assignment and offers a way out", () => {
        eBookConfig.readings = ["ch1/a.html", "ch1/b.html"];
        sphinxPage("/ns/books/published/bk/ch9/z.html");
        addReadingList();
        expect(top().textContent).toContain(
            "this page is not part of the assignment",
        );

        const exit = [...bottom().querySelectorAll("a")].find((a) =>
            a.textContent.includes("Exit Assignment"),
        );
        exit.addEventListener("click", (e) => e.preventDefault());
        exit.click();
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("recognizes assigned activities on a page outside the readings", () => {
        eBookConfig.readings = ["ch1/a.html"];
        sphinxPage(
            "/ns/books/published/bk/ch9/z.html",
            '<div data-component="multiplechoice" id="q1"></div>',
        );
        addReadingList();
        expect(top().textContent).toContain(
            "This page has activities assigned to the current assignment.",
        );
    });
});
