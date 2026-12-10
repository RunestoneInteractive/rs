/*
 * Javascript functions for Single Page App
 * Author: Brad Miller
 * Date: 2022-07-11
 *
 */
var taskId2Task = {};
var taskIdStatus = {};

function handleClick(type) {
    fetch("/author/tasks", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ type: type }),
    })
        .then((response) => response.json())
        .then((data) => {
            getStatus(data.task_id);
        });
}

// Trigger the task to clone a given repo.
// This task is implemented in worker.py
//
function cloneTask() {
    let repo = document.querySelector("#gitrepo");
    let bcname = document.querySelector("#bcname");
    fetch("/author/clone", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ url: repo.value, bcname: bcname.value }),
    })
        .then((response) => response.json())
        .then((data) => {
            taskId2Task[data.task_id] = `clone ${bcname.value}`;
            getStatus(data.task_id);
        });
}

// Schedule a task to build a book then follow its status
function buildTask(bcname) {
    // check to see if the generate box is checked
    let generate = document.querySelector("#generate");
    let gen = false;
    if (generate.checked) {
        gen = true;
    }
    fetch("/author/buildBook", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ bcname: bcname, generate: gen }),
    })
        .then((response) => response.json())
        .then((data) => {
            taskId2Task[data.task_id] = `build ${bcname}`;
            getStatus(data.task_id);
        });
}

function buildPTXTask() { }

// see checkDB in main.py
async function checkDB(el) {
    let response = await fetch("/author/book_in_db", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ bcname: el.value }),
    });
    if (response.ok) {
        let data = await response.json();
        let bookstatus = document.querySelector("#bookstatus");
        let addcoursebutton = document.querySelector("#addcoursebutton");
        if (data.detail) {
            bookstatus.innerHTML = "Book is in the Database";
            addcoursebutton.disabled = true;
        } else {
            bookstatus.innerHTML =
                "Please click the button to add this book to the database";
            addcoursebutton.disabled = false;
        }
    }
}

// This function is called when the "Add Book to Runestone" button is pressed
// see new_course in main.py
async function addCourse() {
    let bcname = document.querySelector("#bcname");
    if (!bcname.value) {
        alert("You must provide a document-id or base course");
        return;
    }
    let repo = document.querySelector("#gitrepo");
    let repo_path = document.querySelector("#repo_path");
    if (repo_path) {
        repo_path = repo_path.value;
        repo_path = repo_path.trim();
        if (!repo.value && !repo_path) {
            alert("You must provide either a github url or path to a local repo");
            return;
        }
        if (repo.value && repo_path) {
            alert(
                "You must provide either a github url or path to a local repo, not both"
            );
            return;
        }
        if (repo_path && !repo_path.startsWith("/books/")) {
            repo_path = "/books/" + repo_path;
        }
    }
    let response = await fetch("/author/add_course", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ bcname: bcname.value.trim(), github: repo.value, repo_path: repo_path })
    });
    if (response.ok) {
        let data = await response.json();
        if (data.detail == "success") {
        }
        if (repo.value) {
            cloneTask();
        } else if (repo_path) {
            // redirect to the /author/editlibrary page
            window.location.href = `/author/editlibrary/${bcname.value.trim()}`;

        }
        // if clone fails we should remove from db? - maybe add a remove button?
        // check for repo to be present.
        let i = 0;
        let iid = setInterval(async function () {
            let res = await getRepoStatus(bcname.value);
            if (res) {
                // add row for the new book.
                let row = document.createElement("tr");
                row.innerHTML = `<td>${bcname.value}</td>
                            <td><button onclick="buildTask('${bcname.value}')" type="button">Build</button></td>
                            <td><button onclick="deployTask('${bcname.value}')" type="button">Deploy</button></td>`;
                let tbl = document.getElementById("booktable");
                tbl.appendChild(row);
                clearInterval(iid);
            }
            i++;
            if (i >= 10) {
                clearInterval(iid);
            }
        }, 1000);
    }
}


function deployTask(bcname) {
    fetch("/author/deployBook", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ bcname: bcname }),
    })
        .then((response) => response.json())
        .then((data) => {
            taskId2Task[data.task_id] = `deploy ${bcname}`;
            getStatus(data.task_id);
        });
}

function useinfoTask(classname) {
    fetch("/author/dumpUseinfo", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ classname: classname }),
    })
        .then((response) => response.json())
        .then((data) => {
            taskId2Task[data.task_id] = `Raw log data for ${classname}`;
            getStatus(data.task_id);
        });
}

function codeTask(classname) {
    fetch("/author/dumpCode", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ classname: classname }),
    })
        .then((response) => response.json())
        .then((data) => {
            taskId2Task[data.task_id] = `Raw code data for ${classname}`;
            getStatus(data.task_id);
        });
}

function assignmentData(classname) {
    fetch(`/author/dump/assignments/${classname}`, {
        method: "GET",
        headers: {
            "Content-Type": "application/json",
        },
    })
        .then((response) => response.json())
        .then((data) => {
            let kind = "logfiles";
            fetch(`/author/dlsAvailable/${kind}`, {
                method: "GET",
                headers: {
                    "Content-Type": "application/json",
                },
            })
                .then((response) => response.json())
                .then((res) => updateDlList(res, kind));
        });
}

function getWithAssess() {
    let withAssess = document.getElementById("with_assess");
    if (withAssess) {
        return withAssess.checked;
    } else {
        return false;
    }
}

function getStartDate() {
    let startDate = document.getElementById("start_date");
    if (startDate) {
        return startDate.value;
    } else {
        return "";
    }
}

function getEndDate() {
    let endDate = document.getElementById("end_date");
    if (endDate) {
        return endDate.value;
    } else {
        return "";
    }
}

function getSampleSize() {
    let sampleSize = document.getElementById("sample_size");
    if (sampleSize) {
        return sampleSize.value;
    } else {
        return "";
    }
}

function getIncludeBasecourse() {
    let includeBasecourse = document.getElementById("include_basecourse");
    if (includeBasecourse) {
        return includeBasecourse.checked;
    } else {
        return false;
    }
}

function getPreserveUsernames() {
    let preserveUsernames = document.getElementById("preserve_user_ids");
    if (preserveUsernames) {
        return preserveUsernames.checked;
    } else {
        return false;
    }
}

// Gets data from the form in anonymize_data.html
// This endpoint requires a valid login + author and/or researcher privileges
function startExtract() {
    // Get / Validate Form fields
    let data = {};
    data.basecourse = document.getElementById("basecourse").value;
    let basecourse = data.basecourse;
    data.with_assess = getWithAssess();
    if (getStartDate()) {
        data.start_date = getStartDate();
    }
    if (getEndDate()) {
        data.end_date = getEndDate();
    }
    data.sample_size = getSampleSize();
    data.include_basecourse = getIncludeBasecourse();

    data.specific_course = document.getElementById("specific_course")?.value?.trim();
    data.preserve_user_ids = getPreserveUsernames();

    if (data.specific_course) {
        validCourses = document.getElementById("clist").value.split(",");
        if (validCourses.indexOf(data.specific_course) < 0) {
            alert(
                `You are not the instructor for ${data.specific_course}. See note.`
            );
            return;
        }
        basecourse = data.specific_course;
    }
    fetch("/author/start_extract", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
    })
        .then((response) => response.json())
        .then((data) => {
            taskId2Task[data.task_id] = `Create Datashop for ${basecourse}`;
            getStatus(data.task_id);
        });
}

async function getRepoStatus(bcname) {
    let response = await fetch("/author/isCloned", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ bcname: bcname }),
    });
    if (response.ok) {
        let data = await response.json();
        if (data.detail == true) {
            return true;
        }
    }
    return false;
}

function showLog(book) {
    fetch(`/author/getlog/${book}`, {
        method: "GET",
        headers: {
            "Content-Type": "application/json",
        },
    })
        .then((response) => response.json())
        .then((res) => {
            let log = document.getElementById("lastlog");
            let div = document.getElementById("lastdiv");
            div.style.display = "block";
            renderLog(log, res.detail);
        })
        .catch((err) => console.log(err));
}

// Classify a line that starts a new log record.  Returns {level, cont}
// where cont says which following unprefixed lines belong to the record,
// or null if the line does not start a record.
//   "text"   - wrapped PreTeXt messages: any line up to a blank line
//   "star"   - only "*   located at: ..." lines (bare PreTeXt messages)
//   "indent" - only indented lines (Sphinx/docutils messages)
//   "trace"  - indented lines plus the final exception line
function logRecordStart(line) {
    const severity = {
        CRITICAL: "error",
        FATAL: "error",
        SEVERE: "error",
        ERROR: "error",
        WARNING: "warning",
        DEPRECATE: "warning",
    };
    // pretext CLI: "ERROR   : * PTX:ERROR: ..."
    let m = line.match(/^(DEBUG|INFO|WARNING|ERROR|CRITICAL)\s*:/);
    if (m) {
        return { level: severity[m[1]] || "info", cont: "text" };
    }
    // bare PreTeXt message: "* PTX:WARNING: ..."
    m = line.match(/^\*\s*PTX:(\w+)/);
    if (m) {
        return { level: severity[m[1]] || "info", cont: "star" };
    }
    if (line.startsWith("Traceback (most recent call last)")) {
        return { level: "error", cont: "trace" };
    }
    // Sphinx: "path/file.rst:39: ERROR: ..."
    m = line.match(/:\d*:? (ERROR|WARNING|SEVERE|CRITICAL):/);
    if (m) {
        return { level: severity[m[1]], cont: "indent" };
    }
    return null;
}

// A PreTeXt location line, e.g.
//   INFO    : *    located within: "expl-overload" (xml:id), "..." (title)
// It belongs to the message above it, so it must not change the current
// severity.  The xml:id is captured so it can be highlighted.
const LOCATION_RE = /^(?:INFO\s*:\s*)?\*\s+located (?:at|within):/;
const XMLID_RE = /("[^"]+") \(xml:id\)/;

// Render the build log into pre, coloring ERROR records red and WARNING
// records orange.  The xml:id in a location line takes the color of the
// message it locates.
function renderLog(pre, text) {
    pre.replaceChildren();
    let level = "info";
    let cont = null;
    for (const line of text.split("\n")) {
        let span = document.createElement("span");
        if (LOCATION_RE.test(line)) {
            // further location lines are matched here, so only the bare
            // PreTeXt form needs its continuation kept
            if (cont !== "star") cont = null;
            appendLocation(span, line, level, cont === "star");
            pre.appendChild(span);
            continue;
        }
        let start = logRecordStart(line);
        let lineLevel = "info";
        if (start) {
            ({ level, cont } = start);
            lineLevel = level;
        } else if (line.trim() === "") {
            cont = null;
        } else if (cont === "text") {
            lineLevel = level;
        } else if (cont === "star" && /^\*\s/.test(line)) {
            lineLevel = level;
        } else if ((cont === "indent" || cont === "trace") && /^\s/.test(line)) {
            lineLevel = level;
        } else if (cont === "trace") {
            // the exception line ends the traceback
            lineLevel = level;
            cont = null;
        } else {
            cont = null;
        }
        span.textContent = line + "\n";
        if (lineLevel !== "info") {
            span.className = `log-${lineLevel}`;
        }
        pre.appendChild(span);
    }
}

function appendLocation(span, line, level, colorLine) {
    if (colorLine && level !== "info") {
        span.className = `log-${level}`;
    }
    let m = line.match(XMLID_RE);
    if (!m) {
        span.textContent = line + "\n";
        return;
    }
    let id = document.createElement("span");
    id.className = "log-xmlid";
    if (level !== "info") {
        id.classList.add(`log-${level}`);
    }
    id.textContent = m[1];
    span.append(line.slice(0, m.index), id, line.slice(m.index + m[1].length) + "\n");
}

/**
 * Say something to screen readers through the page's #task-announcer live
 * region (author/logfiles.html).  Pages without one stay silent.
 */
function announceTask(message) {
    const announcer = document.getElementById("task-announcer");
    if (announcer) {
        announcer.textContent = message;
    }
}

// The same style as localize-times.js: the reader's clock, zone shown.
const TIME_STYLE = {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
};

/**
 * A <time> element for an ISO 8601 UTC instant, shown on the reader's clock
 * by localize-times.js, like the times the server renders.
 */
function fileTime(iso) {
    const time = document.createElement("time");
    time.setAttribute("datetime", iso);
    time.dataset.rsLocalize = "long";
    time.textContent = new Date(iso).toLocaleString(undefined, TIME_STYLE);
    return time;
}

/**
 * Bring the download list up to date with /author/dlsAvailable: add new
 * files, refresh the time of files made again, and announce both.
 *
 * @param {string} [lead] what to announce first, such as the task that made
 *     the file.  One announcement, so neither cuts the other off.
 */
function updateDlList(res, kind, lead = "") {
    let dlList = document.getElementById("csv_files_available");
    const modified = res.modified || {};
    const onPage = {};
    for (const li of dlList.children) {
        const fname = li.querySelector(".logfilename");
        if (fname) {
            onPage[fname.textContent] = li;
        }
    }
    const ready = [];
    for (const f of res.ready_files) {
        let li = onPage[f];
        if (!li) {
            li = document.createElement("li");
            const a = document.createElement("a");
            a.href =
                kind === "datashop"
                    ? `/author/getdatashop/${f}`
                    : `/author/getfile/${f}`;
            const name = document.createElement("span");
            name.className = "logfilename";
            name.textContent = f;
            a.appendChild(name);
            li.appendChild(a);
            if (modified[f]) {
                const mtime = document.createElement("span");
                mtime.className = "logfilemtime";
                mtime.appendChild(fileTime(modified[f]));
                li.append(" (updated ", mtime, ")");
            }
            dlList.appendChild(li);
            ready.push(f);
            continue;
        }
        // A file made again keeps its place in the list; update its time.
        const old = li.querySelector(".logfilemtime time");
        if (modified[f] && old && old.getAttribute("datetime") !== modified[f]) {
            old.replaceWith(fileTime(modified[f]));
            ready.push(f);
        }
    }
    if (window.rsLocalizeTimes) {
        window.rsLocalizeTimes(dlList);
    }
    const none = document.getElementById("csv_files_none");
    if (none && dlList.children.length > 0) {
        none.hidden = true;
    }
    let files = "";
    if (ready.length > 0) {
        files =
            ready.length === 1
                ? `${ready[0]} is ready to download.`
                : `${ready.join(", ")} are ready to download.`;
    }
    const message = [lead, files].filter(Boolean).join(" ");
    if (message) {
        announceTask(message);
    }
}

// This checks on the task status from a previously scheduled task.
// todo: how to report the status better
function getStatus(taskID) {
    fetch(`/author/tasks/${taskID}`, {
        method: "GET",
        headers: {
            "Content-Type": "application/json",
        },
    })
        .then((response) => response.json())
        .then((res) => {
            let d = new Date();
            let taskName = taskId2Task[taskID];
            console.log(`Task Status ${JSON.stringify(res)}`);
            if (res.task_status === "ERRORS" ) {
                taskIdStatus[taskID] = "ERRORS";
            }
            if (!res.task_result) {
                // this likely means the task had errors but still finished
                if (taskIdStatus[taskID] === "ERRORS") {
                    res.task_status = "COMPLETE";
                    res.task_result = {};
                    res.task_result.current = "Build completed with errors - check log";
                } else {
                    res.task_result = {};
                    res.task_result.current = "";
                }
                // res.task_result = {};
                // if (
                //     res.task_status == "SUCCESS" ||
                //     res.task_status == "FAILURE"
                // ) {
                //     res.task_result.current = res.task_status;
                // } else {
                //     res.task_result.current = "Awaiting result status";
                // }
            }
            const message =
                res.task_result.current || "Non-fatal errors found - Check log";
            // Cells are filled with textContent, so a message is shown as
            // written, never parsed as HTML.
            const cells = [
                taskName || "Task",
                d.toLocaleString(undefined, TIME_STYLE),
                res.task_status,
                message,
            ].map((text) => {
                const td = document.createElement("td");
                td.textContent = text;
                return td;
            });
            let row = document.getElementById(`${taskID}`);
            if (!row) {
                const noTasks = document.getElementById("no-tasks");
                if (noTasks) {
                    noTasks.remove();
                }
                row = document.getElementById("tasks").insertRow(0);
                row.id = `${taskID}`;
                // The row updates every second, so only the start and the
                // end are announced.
                announceTask(`${taskName || "Task"} started.`);
            }
            row.replaceChildren(...cells);

            const taskStatus = res.task_status;
            if (taskStatus === "SUCCESS" || taskStatus === "FAILURE" || taskStatus === "COMPLETE") {
                let outcome = `${taskName || "Task"} ${
                    taskStatus === "FAILURE" ? "failed" : "finished"
                }: ${message}`;
                if (!/[.!?]$/.test(outcome)) {
                    outcome += ".";
                }
                if (
                    res.task_result.current == "csv.zip file created" ||
                    res.task_result.current == "Ready for download"
                ) {
                    let kind = "datashop";
                    if (res.task_result.current == "csv.zip file created") {
                        kind = "logfiles";
                    }
                    // Get the list of files for download and add to the list.
                    fetch(`/author/dlsAvailable/${kind}`, {
                        method: "GET",
                        headers: {
                            "Content-Type": "application/json",
                        },
                    })
                        .then((response) => response.json())
                        .then((res) => updateDlList(res, kind, outcome));
                } else {
                    announceTask(outcome);
                }
                return false;
            }
            setTimeout(function () {
                getStatus(res.task_id);
            }, 1000);
        })
        .catch((err) => console.log(err));
}
