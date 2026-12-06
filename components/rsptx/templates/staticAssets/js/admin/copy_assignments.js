/* Copy assignments (admin/instructor/copy_assignments.html)
 *
 * Two steps: pick a source course, then pick one assignment or all of them.
 * The course list is fetched rather than rendered into a <select> because it
 * now spans every course that shares something, not just the instructor's own.
 *
 * The courses are a radio group: one Tab stop, the arrow keys move between
 * courses, and screen readers say "radio button, checked, 3 of 10" with no
 * help from us.  Arrowing through a radio group checks each course in turn,
 * so the assignment list waits for the choice to settle, and a reply for a
 * course already passed is dropped.
 *
 * Screen readers hear what the lists now hold through #announcer, the copy's
 * progress and result through #copyStatus (both role="status"), and failures
 * through #courseError and #copyError (role="alert").
 */

const SEARCH_DEBOUNCE_MS = 300;
const SELECT_SETTLE_MS = 300;
const COURSE_PAGE_SIZE = 25;

let selectedCourse = null;
let searchTimer = null;
let selectTimer = null;
let coursePage = 0;
let courseRequests = 0; // numbers the course list requests; only the latest is shown
let assignmentsRequest = null; // AbortController while an assignment list loads
let copying = false;

function debounce(fn, ms) {
    return function (...args) {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => fn(...args), ms);
    };
}

function plural(n, noun) {
    return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function badge(text, kind) {
    const span = document.createElement("span");
    span.className = `badge badge-${kind} course-badge`;
    span.textContent = text;
    return span;
}

// Words for screen readers only, such as the comma that keeps a course name
// from running into its badge ("fopp, Official", not "foppOfficial").
function hiddenText(text) {
    const span = document.createElement("span");
    span.className = "visually-hidden";
    span.textContent = text;
    return span;
}

function note(text) {
    const p = document.createElement("p");
    p.className = "text-muted";
    p.textContent = text;
    return p;
}

// --- Announcements and messages ---------------------------------------------

function announce(message) {
    document.getElementById("announcer").textContent = message;
}

// The regions are always on the page and start empty; adding a message to
// one is what gets it read out.
function showFailure(regionId, message) {
    const box = document.createElement("p");
    box.className = "alert alert-danger";
    box.textContent = message;
    document.getElementById(regionId).replaceChildren(box);
}

function showCopyStatus(message, done = false) {
    const box = document.createElement("p");
    box.className = done ? "alert alert-success" : "copy-progress";
    box.textContent = message;
    document.getElementById("copyStatus").replaceChildren(box);
}

function clearRegion(regionId) {
    document.getElementById(regionId).replaceChildren();
}

// --- Step 1: courses -------------------------------------------------------

async function loadCourses(announceResult = true) {
    const results = document.getElementById("courseResults");
    const search = document.getElementById("courseSearch").value;
    const params = new URLSearchParams({
        search,
        use_base_course: document.getElementById("useBaseCourse").checked,
        only_my_courses: document.getElementById("onlyMyCourses").checked,
        page: coursePage,
        limit: COURSE_PAGE_SIZE,
    });
    // Typing sends a request per pause; a slow early reply must not land on
    // top of a later one.
    const request = ++courseRequests;

    let data;
    try {
        const response = await fetch(`/admin/instructor/shareable_courses?${params}`);
        if (!response.ok) {
            throw new Error(response.statusText);
        }
        data = await response.json();
    } catch (error) {
        if (request === courseRequests) {
            showFailure(
                "courseError",
                "Could not load the list of courses. Reload the page to try again."
            );
        }
        return;
    }
    if (request !== courseRequests) {
        return;
    }

    clearRegion("courseError");
    renderPager(data.pagination);

    if (!data.courses.length) {
        const message = search.trim()
            ? "No courses match that search."
            : "No courses to show.";
        results.replaceChildren(note(message));
        if (announceResult) {
            announce(message);
        }
        return;
    }

    const fieldset = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.className = "visually-hidden";
    legend.textContent = "Courses you can copy from";
    fieldset.appendChild(legend);
    for (const course of data.courses) {
        fieldset.appendChild(courseRow(course));
    }
    results.replaceChildren(fieldset);

    // The list scrolls inside its own box, so a fresh page has to start at the
    // top of it -- otherwise page 2 opens halfway down.
    results.scrollTop = 0;

    if (announceResult) {
        announce(courseCount(data.pagination, data.courses.length));
    }
}

// "12 courses", or with more than one page, "120 courses, page 2 of 5".
function courseCount(pagination, shown) {
    if (!pagination) {
        return plural(shown, "course");
    }
    let text = plural(pagination.total, "course");
    if (pagination.pages > 1) {
        text += `, page ${pagination.page + 1} of ${pagination.pages}`;
    }
    return text;
}

// Start over at page one: any change to the filters makes the page number
// meaningless, and staying on page 4 of the old result set is how a search
// that did match comes back empty.
function reloadCourses() {
    coursePage = 0;
    loadCourses();
}

function pagerButton(label, disabled, page) {
    const button = document.createElement("button");
    button.type = "button";
    // Not .btn: that one is sized for a page's main action, and this is a
    // control the reader should be able to ignore.
    button.className = "pager-btn";
    button.textContent = label;
    button.disabled = disabled;
    button.onclick = async () => {
        coursePage = page;
        await loadCourses();
        // Rendering the pager replaced the button that was just clicked, so
        // hand focus to its stand-in -- or to the other one, when the page it
        // moved to is the last and this button came back disabled.
        const buttons = [
            ...document.getElementById("coursePagination").querySelectorAll("button"),
        ].filter((candidate) => !candidate.disabled);
        const replacement =
            buttons.find((candidate) => candidate.textContent === label) || buttons[0];
        if (replacement) {
            replacement.focus();
        }
    };
    return button;
}

// The list spans every course that shares, not just this instructor's, so it
// runs to more pages than anyone would scroll. Without this the first page was
// all there was, and a course further down the alphabet could not be reached
// at all.
function renderPager(pagination) {
    const pager = document.getElementById("coursePagination");
    pager.innerHTML = "";

    if (!pagination || pagination.pages <= 1) {
        return;
    }

    const page = pagination.page;

    pager.appendChild(pagerButton("Previous", page === 0, page - 1));

    const status = document.createElement("span");
    status.className = "pager-status";
    // The total is here because it is the answer to "is what I want even in
    // this list": a count of 400 says to search rather than to keep clicking.
    // Screen readers hear the same through #announcer.
    status.textContent = `Page ${page + 1} of ${pagination.pages} — ${plural(
        pagination.total,
        "course"
    )}`;
    pager.appendChild(status);

    pager.appendChild(
        pagerButton("Next", page >= pagination.pages - 1, page + 1)
    );
}

function courseRow(course) {
    // A label around the radio, so the whole row picks the course.
    const row = document.createElement("label");
    row.className = "course-row";

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "sourceCourse";
    radio.value = course.id;
    // The choice outlives the list: it is checked again whenever a search or
    // page brings it back into view.
    radio.checked = selectedCourse !== null && selectedCourse.id === course.id;
    radio.addEventListener("change", () => {
        if (radio.checked) {
            selectCourse(course);
        }
    });
    row.appendChild(radio);

    const body = document.createElement("span");
    body.className = "course-row-body";

    const title = document.createElement("span");
    title.className = "course-row-title";
    title.textContent = course.course_name;
    body.appendChild(title);

    if (course.is_official) {
        body.append(hiddenText(", "), badge("Official", "primary"));
    }
    if (course.is_mine) {
        body.append(hiddenText(", "), badge("Yours", "secondary"));
    }

    // The details are the radio's description rather than part of its name,
    // so moving through the list says each course's name first.
    const meta = document.createElement("span");
    meta.className = "course-row-meta";
    meta.id = `course-meta-${course.id}`;
    meta.setAttribute("aria-hidden", "true");
    const where = course.is_official
        ? course.book_title
        : [course.institution, course.book_title].filter(Boolean).join(" · ");
    meta.textContent = `${where} — ${plural(course.shareable_count, "assignment")}`;
    body.appendChild(meta);
    radio.setAttribute("aria-describedby", meta.id);

    row.appendChild(body);
    return row;
}

function selectCourse(course) {
    selectedCourse = course;

    // Step 2 says which course it is for, since the choice may have
    // scrolled out of view.
    document.getElementById("sourceCourseName").textContent =
        ` from ${course.course_name}`;
    document
        .getElementById("assignSelection")
        .replaceChildren(note("Loading assignments…"));
    document.getElementById("copyControls").hidden = true;
    clearRegion("copyStatus");
    clearRegion("copyError");

    // Drop the list for the course just left now, not when this one's
    // request starts: it could otherwise land during the wait below.
    if (assignmentsRequest) {
        assignmentsRequest.abort();
        assignmentsRequest = null;
    }
    clearTimeout(selectTimer);
    selectTimer = setTimeout(() => loadAssignments(course), SELECT_SETTLE_MS);
}

// --- Step 2: assignments ---------------------------------------------------

/**
 * Fill step 2 with what `course` has to copy.  `reload` is the refresh
 * after a copy: it says nothing, and keeps the Copy button (which has focus)
 * on the page.
 */
async function loadAssignments(course, reload = false) {
    if (assignmentsRequest) {
        assignmentsRequest.abort();
    }
    const request = new AbortController();
    assignmentsRequest = request;
    updateCopyButton();

    const container = document.getElementById("assignSelection");
    const controls = document.getElementById("copyControls");

    let data;
    try {
        const params = new URLSearchParams({ course_name: course.course_name });
        const response = await fetch(`/admin/instructor/source_assignments?${params}`, {
            signal: request.signal,
        });
        if (!response.ok) {
            throw new Error(response.statusText);
        }
        data = await response.json();
    } catch (error) {
        if (request.signal.aborted) {
            return;
        }
        assignmentsRequest = null;
        updateCopyButton();
        container.replaceChildren();
        if (!reload) {
            controls.hidden = true;
        }
        showFailure(
            "copyError",
            `Could not load the assignments for ${course.course_name}. Reload the page to try again.`
        );
        return;
    }
    if (request.signal.aborted) {
        return;
    }
    assignmentsRequest = null;
    updateCopyButton();

    if (!data.assignments.length) {
        container.replaceChildren(note("That course has nothing you can copy."));
        controls.hidden = true;
        if (!reload) {
            announce(`${course.course_name} has nothing you can copy.`);
        }
        return;
    }

    const label = document.createElement("label");
    label.textContent = "Select what to copy:";
    label.setAttribute("for", "assignmentsDropdown");

    const dropdown = document.createElement("select");
    dropdown.classList.add("form-control");
    dropdown.id = "assignmentsDropdown";

    // Bulk is the common case and the reason to use this page rather than the
    // assignment browser, so it leads and is selected by default.
    const total = data.assignments.length;
    const newCount = data.assignments.filter((a) => !a.already_imported).length;
    const allOpt = document.createElement("option");

    allOpt.value = "";
    allOpt.text =
        newCount === total
            ? `All assignments (${newCount})`
            : `All assignments (${newCount} new, ${total - newCount} already copied)`;
    allOpt.selected = true;
    dropdown.appendChild(allOpt);

    for (const assign of data.assignments) {
        const opt = document.createElement("option");
        opt.value = assign.id;
        opt.dataset.name = assign.name;
        opt.text = assign.already_imported
            ? `${assign.name} — already copied as "${assign.imported_as}"`
            : assign.name;
        dropdown.appendChild(opt);
    }

    const parts = [label, dropdown];
    if (data.truncated) {
        const truncated = document.createElement("small");
        truncated.id = "assignmentsTruncated";
        truncated.className = "form-text text-muted";
        truncated.textContent =
            "This course has more assignments than are listed. \"All assignments\" still copies every one of them.";
        dropdown.setAttribute("aria-describedby", truncated.id);
        parts.push(truncated);
    }
    container.replaceChildren(...parts);
    controls.hidden = false;

    if (!reload) {
        let message = `${course.course_name}: ${plural(total, "assignment")}`;
        if (newCount < total) {
            message += `, ${total - newCount} already copied`;
        }
        announce(`${message}. Choose what to copy below.`);
    }
}

// Never disabled: a disabled button loses keyboard focus, and the Copy button
// has it while a copy runs.  Presses are ignored instead.
function updateCopyButton() {
    const button = document.getElementById("copyButton");
    if (copying || assignmentsRequest) {
        button.setAttribute("aria-disabled", "true");
    } else {
        button.removeAttribute("aria-disabled");
    }
}

/**
 * POST the copy.  The server answers in JSON, failures included; any other
 * reply (an expired login sends back a page) gets a message that says what
 * to do, rather than a JSON parse error.
 */
async function postCopy(body) {
    const response = await fetch("/admin/instructor/copy_assignment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const type = response.headers.get("Content-Type") || "";
    if (!type.includes("application/json")) {
        throw new Error(
            `the server sent an unexpected reply (status ${response.status}). ` +
                "Reload the page, logging in again if asked, and try again."
        );
    }
    const data = await response.json();
    return { status: response.status, success: data.success, message: data.message };
}

async function copyAssignments() {
    const dropdown = document.getElementById("assignmentsDropdown");
    if (copying || assignmentsRequest || !selectedCourse || !dropdown) {
        return;
    }

    const course = selectedCourse;
    const option = dropdown.options[dropdown.selectedIndex];
    const chosen = option.value;
    const what = chosen === "" ? "all assignments" : `"${option.dataset.name}"`;

    clearRegion("copyError");
    copying = true;
    updateCopyButton();
    showCopyStatus(`Copying ${what} from ${course.course_name}…`);

    try {
        const data = await postCopy({
            source_course_id: course.id,
            // "" is the All option; the endpoint reads a missing id as "all".
            assignment_id: chosen === "" ? null : Number(chosen),
        });
        if (data.success) {
            showCopyStatus(data.message, true);
            // Reload the list so what just came across shows as already copied
            // rather than inviting a second pass.
            if (selectedCourse === course) {
                await loadAssignments(course, true);
            }
        } else {
            clearRegion("copyStatus");
            showFailure(
                "copyError",
                "Copy failed: " +
                    (data.message || `the server refused it (status ${data.status}).`)
            );
        }
    } catch (error) {
        clearRegion("copyStatus");
        showFailure("copyError", `Copy failed: ${error.message}`);
    } finally {
        copying = false;
        updateCopyButton();
    }
}

document.addEventListener("DOMContentLoaded", function () {
    document
        .getElementById("courseSearch")
        .addEventListener("input", debounce(reloadCourses, SEARCH_DEBOUNCE_MS));
    document
        .getElementById("useBaseCourse")
        .addEventListener("change", reloadCourses);
    document
        .getElementById("onlyMyCourses")
        .addEventListener("change", reloadCourses);
    // Nothing to announce on arrival: the list is simply there.
    loadCourses(false);
});
