/**
 * Tests for the user ("bust") menu built into the PreTeXt navbar.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { buildUserMenu } from "../js/user-menu.js";

function menuPage() {
    document.body.innerHTML = `
<template id="ptx-user-dropdown-content_item-template"><li><a class="item" href="#">x</a></li></template>
<template id="ptx-user-dropdown-content_separator-template"><hr></template>
<div class="dropdown-content" data-deprecated></div>
<ul id="ptx-user-dropdown_rs-content"></ul>`;
}

const hrefs = () =>
    [...document.querySelectorAll("#ptx-user-dropdown_rs-content a")].map((a) =>
        a.getAttribute("href"),
    );

describe("buildUserMenu", () => {
    const saved = {};
    beforeEach(() => {
        for (const k of [
            "isInstructor",
            "isAuthor",
            "isEditor",
            "hasPeerAssignments",
            "authorServerUrl",
        ]) {
            saved[k] = eBookConfig[k];
        }
        menuPage();
    });
    afterEach(() => {
        Object.assign(eBookConfig, saved);
        eBookConfig.course = "test_course";
    });

    it("builds the student menu and drops the deprecated one", () => {
        buildUserMenu();
        expect(document.querySelector("[data-deprecated]")).toBeNull();
        expect(hrefs()).toEqual([
            "/ns/course/index",
            "/assignment/student/chooseAssignment",
            "/assignment/peer/student",
            "/assignment/student/studentreport",
            "/admin/auth/my_courses",
            "/admin/auth/profile",
            "/admin/auth/logout",
            "/admin/problem/report",
        ]);
        expect(
            document.querySelectorAll("#ptx-user-dropdown_rs-content hr"),
        ).toHaveLength(3);
    });

    it("leaves out student peer instruction when the course has none", () => {
        eBookConfig.hasPeerAssignments = false;
        buildUserMenu();
        expect(hrefs()).not.toContain("/assignment/peer/student");
    });

    it("adds instructor, author and editor links", () => {
        Object.assign(eBookConfig, {
            isInstructor: true,
            isAuthor: true,
            isEditor: true,
            authorServerUrl: "/author",
        });
        buildUserMenu();
        expect(hrefs()).toEqual(
            expect.arrayContaining([
                "/admin/instructor/menu",
                "/assignment/peer/instructor",
                "/author/",
                "/admin/editor/manage_exercises",
                "/assignment/instructor/invoice_request",
            ]),
        );
    });

    it("shortens a long course name and keeps the full one as a tooltip", () => {
        eBookConfig.course = "a_very_long_course_name_that_exceeds_thirty";
        buildUserMenu();
        const name = document.querySelector(
            "#ptx-user-dropdown_rs-content span.item",
        );
        expect(name.title).toBe(eBookConfig.course);
        expect(name.innerText).toBe("a_very_long_..._exceeds_thirty");
    });

    it("does nothing when the book has no menu templates", () => {
        document.body.innerHTML = "<div></div>";
        expect(() => buildUserMenu()).not.toThrow();
    });
});
