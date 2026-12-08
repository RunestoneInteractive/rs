// ---------------------------------------------------------------------------
// Reading-assignment navigation
//
// When a student opens a reading assignment, the assignment page stores it in
// localStorage as ``currentAssignmentInfo_<course>``. Book pages then show
// where the student is in the assignment:
//
//   Active assignment: [Ch 15 reading]
//   Page 3 of 7, [Back to page 2 of 7: ...]            (top of page)
//   ...
//   Active assignment: [Ch 15 reading]
//   [Continue to page 4 of 7: ...]                     (bottom of page)
//
// or, on a page that is not one of the readings, a notice with a link to
// leave the assignment.
// ---------------------------------------------------------------------------

function assignmentStorageKey() {
    return `currentAssignmentInfo_${eBookConfig.course}`;
}

function forgetAssignment() {
    localStorage.removeItem(assignmentStorageKey());
}

function paragraph(text = "") {
    const p = document.createElement("p");
    p.textContent = text;
    return p;
}

function link(href, text) {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = text;
    return a;
}

/** True when any activity on this page is one of the assignment's questions. */
function pageHasAssignedActivity(questions) {
    let pageExercises = Object.keys(window.componentMap || {});
    if (pageExercises.length == 0) {
        pageExercises = Array.from(
            document.querySelectorAll("[data-component]"),
            (el) => el.id,
        );
    }
    return pageExercises.some((ex) => questions.includes(ex));
}

export function addReadingList() {
    const assignment_info_string = localStorage.getItem(assignmentStorageKey());
    if (!assignment_info_string || !eBookConfig.readings) {
        return;
    }
    const assignment_info = JSON.parse(assignment_info_string);
    const reading_names = assignment_info.readingNames;

    const active = document.createElement("div");
    active.textContent = "Active assignment: ";
    active.append(
        link(
            `/assignment/student/doAssignment?assignment_id=${assignment_info.id}`,
            assignment_info.name,
        ),
    );

    const exit_link = link(window.location.pathname, " Exit Assignment");
    exit_link.addEventListener("click", forgetAssignment);

    // Readings are named by the last two path parts (chapter/page.html), or
    // in a PreTeXt book, where every page sits in one directory, by the last.
    const cur_path_parts = window.location.pathname.split("/");
    let name = cur_path_parts.slice(-2).join("/");
    const ptxbook = document.body.classList.contains("pretext");
    let endLop = 2;
    if (ptxbook) {
        eBookConfig.readings = eBookConfig.readings.map((r) =>
            r.split("/").pop(),
        );
        name = name.split("/").pop();
        endLop = 1;
    }
    const readingUrl = (reading) =>
        [
            ...cur_path_parts.slice(0, cur_path_parts.length - endLop),
            reading,
        ].join("/");

    const position = eBookConfig.readings.indexOf(name);
    const num_readings = eBookConfig.readings.length;

    // Top of the page. Built first: the bottom reuses `active` itself, so
    // these copies must be taken before it is changed.
    let fst = active.cloneNode(true);
    if (position > 0) {
        const txt = paragraph(`Page ${position + 1} of ${num_readings}, `);
        txt.append(
            link(
                readingUrl(eBookConfig.readings[position - 1]),
                `Back to page ${position} of ${num_readings}: ${reading_names[position - 1]}.`,
            ),
        );
        fst.append(txt);
    } else if (position == 0) {
        fst.append(paragraph(`Page 1 of ${num_readings}.`));
    } else {
        // This isn't a reading page in the assignment; it may still have
        // activities that are assigned.
        const txt = paragraph(
            pageHasAssignedActivity(assignment_info.questions)
                ? "This page has activities assigned to the current assignment."
                : "Notice: this page is not part of the assignment.",
        );
        txt.append(exit_link);
        fst.append(txt);
    }

    // Bottom of the page.
    let snd;
    if (position == num_readings - 1) {
        // no more readings
        snd = active;
        snd.append(
            paragraph(
                `Page ${num_readings} of ${num_readings}: ${reading_names[position]}`,
            ),
        );
    } else if (position >= 0) {
        snd = active;
        const txt = paragraph();
        txt.append(
            link(
                readingUrl(eBookConfig.readings[position + 1]),
                `Continue to page ${position + 2} of ${num_readings}: ${reading_names[position + 1]}`,
            ),
        );
        snd.append(txt);
    } else {
        snd = active.cloneNode(true);
        const txt = paragraph(
            "Notice: this page is not part of the assignment. To remove this warning click ",
        );
        const exit_clone = exit_link.cloneNode(true);
        exit_clone.addEventListener("click", forgetAssignment);
        txt.append(exit_clone);
        snd.append(txt);
    }

    const top = document.createElement("div");
    top.className = "ptx-runestone-container";
    fst.className = "runestone assignment-nav top-assignment-nav";
    top.append(fst);

    const bottom = document.createElement("div");
    bottom.className = "ptx-runestone-container";
    snd.className = "runestone assignment-nav bottom-assignment-nav";
    bottom.append(snd);

    if (ptxbook) {
        const content = document.getElementById("ptx-content");
        if (content) {
            content.insertBefore(top, content.firstChild);
        }
        const pc = document.getElementById("scprogresscontainer");
        if (pc) {
            pc.style.marginBottom = "20px";
            pc.appendChild(bottom);
        }
        return;
    }
    const mainContent = document.getElementById("main-content");
    if (mainContent) {
        mainContent.insertBefore(top, mainContent.firstChild);
        mainContent.appendChild(bottom);
    }
}
