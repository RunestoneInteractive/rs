/**
 * assignmentoverview.js — Assignment Summary Report frontend logic
 *
 * Flow:
 *  1. Instructor selects an assignment, clicks "Generate Report"
 *  2. POST /analytics/assignmentoverview/generate → receives task_id + assignment_id
 *  3. Poll GET /analytics/assignmentoverview/result/{task_id} every 2s
 *  4. On complete: render the table; student column headers link to drilldown
 *  5. On error: show error message
 *
 * Screen readers hear each step through #report-announcer, and errors
 * through #error-area (role="alert").
 */

(function () {
    "use strict";

    const POLL_INTERVAL_MS = 2000;

    // Fixed stat columns that appear before the per-student columns.
    // These are not clickable links.
    const FIXED_COLS = new Set([
        "Question", "Type", "Points", "Interactions",
        "First", "Last", "# Correct", "# Incorrect", "# Never Tried", "Avg Score",
    ]);
    // Shown as the page shows other times: on the reader's clock, with the
    // zone (see common/localize_times.html).
    const TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short",
    });
    const ISO_UTC = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
    const ERROR_ID = "assignment-error";

    let currentTaskId = null;
    let currentAssignmentId = null;
    let pollTimer     = null;
    let building      = false;  // a report is being built
    let assignmentName = "";    // for the caption and announcements

    const select = document.getElementById("assignment-select");

    // -------------------------------------------------------------------------
    // Public entry point — Generate Report button
    // -------------------------------------------------------------------------
    window.generateReport = function () {
        // The button stays enabled, so it keeps focus; repeat presses are
        // ignored instead.
        if (building) return;

        const assignmentId = select.value;
        if (!assignmentId) {
            // Said in the page, next to the problem, rather than in a
            // browser alert box.
            resetUI();
            showError("Choose an assignment, then generate the report.");
            select.setAttribute("aria-invalid", "true");
            select.setAttribute("aria-describedby", ERROR_ID);
            select.focus();
            return;
        }
        assignmentName = select.selectedOptions[0].dataset.name;

        resetUI();
        setBuilding(true);
        showStatus("Submitting report request\u2026");
        announce(`Building the report for ${assignmentName}\u2026`);

        fetch("/admin/analytics/assignmentoverview/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ assignment_id: assignmentId }),
        })
            .then(handleFetchError)
            .then((res) => res.json())
            .then((data) => {
                currentTaskId       = data.task_id;
                currentAssignmentId = data.assignment_id || assignmentId;
                showStatus("Building report\u2026");
                pollTimer = setInterval(pollResult, POLL_INTERVAL_MS);
            })
            .catch(showError);
    };

    // -------------------------------------------------------------------------
    // Public entry point — Download CSV button
    // -------------------------------------------------------------------------
    window.downloadCSV = function () {
        if (!currentTaskId) return;
        window.location.href = `/admin/analytics/assignmentoverview/csv/${currentTaskId}`;
    };

    // -------------------------------------------------------------------------
    // Download Submissions link -- follows the assignment select
    // -------------------------------------------------------------------------
    window.updateDownloadSubmissions = function () {
        const assignmentId = select.value;
        const link = document.getElementById("download-submissions-btn");
        link.hidden = !assignmentId;
        link.href = assignmentId
            ? `/assignment/instructor/download_assignment/${encodeURIComponent(assignmentId)}`
            : "#";
    };
    select.addEventListener("change", window.updateDownloadSubmissions);

    // Choosing an assignment answers "Choose an assignment".
    select.addEventListener("change", () => {
        if (select.value && select.getAttribute("aria-invalid")) {
            clearError();
        }
    });

    // -------------------------------------------------------------------------
    // Polling
    // -------------------------------------------------------------------------
    function pollResult() {
        if (!currentTaskId) return;

        fetch(`/admin/analytics/assignmentoverview/result/${currentTaskId}`)
            .then(handleFetchError)
            .then((res) => res.json())
            .then((payload) => {
                if (payload.status === "complete") {
                    stopPolling();
                    renderTable(payload.data);
                } else if (payload.status === "error") {
                    stopPolling();
                    showError(payload.message || "An unknown error occurred.");
                }
                // else "pending" — keep polling
            })
            .catch((err) => {
                stopPolling();
                showError(err);
            });
    }

    function stopPolling() {
        if (pollTimer !== null) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        setBuilding(false);
    }

    // -------------------------------------------------------------------------
    // Table rendering
    // -------------------------------------------------------------------------
    function renderTable(data) {
        hideStatus();

        if (!data || data.length === 0) {
            showError("No data found for the selected assignment.");
            return;
        }

        const students = Object.keys(data[0]).filter((k) => !FIXED_COLS.has(k)).length;
        const summary = `${plural(data.length, "question")}, ${plural(students, "student")}`;

        document.getElementById("results-area").style.display = "block";
        document.getElementById("row-count").textContent = summary;

        renderReportTable(document.getElementById("report-table"), data, {
            caption:
                `Assignment summary for ${assignmentName}: ` +
                "one row per question, one column per student",
            headerHref(k) {
                if (FIXED_COLS.has(k)) return null;
                // Student column: "Last, First (username)" — extract username for link
                const match = k.match(/\(([^)]+)\)$/);
                const sid   = match ? match[1] : k;
                return `/admin/analytics/assignmentoverview/student?sid=${encodeURIComponent(sid)}&assignment_id=${encodeURIComponent(currentAssignmentId)}`;
            },
            // Student score cells: green if > 0, red if 0 (blank stays plain)
            cellClass(k, value) {
                if (FIXED_COLS.has(k) || value === null || value === "" || value === undefined) {
                    return null;
                }
                return parseFloat(value) > 0 ? "score-good" : "score-bad";
            },
            cellText(k, value) {
                if (value === null || value === undefined || value === "") {
                    return FIXED_COLS.has(k) ? "" : noGrade();
                }
                if (typeof value === "string" && ISO_UTC.test(value)) {
                    return TIME_FORMAT.format(new Date(value));
                }
                return String(value);
            },
        });
        announce(`Report ready for ${assignmentName}: ${summary}.`);
    }

    /**
     * A student with no grade for a question: a dash to see, "no grade" to
     * hear, rather than an empty cell read only as "blank".
     */
    function noGrade() {
        const span = document.createElement("span");
        const dash = document.createElement("span");
        dash.setAttribute("aria-hidden", "true");
        dash.textContent = "\u2014";
        const words = document.createElement("span");
        words.className = "visually-hidden";
        words.textContent = "no grade";
        span.append(dash, words);
        return span;
    }

    // -------------------------------------------------------------------------
    // UI helpers
    // -------------------------------------------------------------------------
    function plural(n, noun) {
        return `${n} ${noun}${n === 1 ? "" : "s"}`;
    }

    function resetUI() {
        stopPolling();
        clearError();
        document.getElementById("results-area").style.display = "none";
        document.getElementById("report-table").replaceChildren();
        currentTaskId = null;
        currentAssignmentId = null;
    }

    function setBuilding(on) {
        building = on;
        const btn = document.getElementById("generate-btn");
        if (on) {
            btn.setAttribute("aria-disabled", "true");
        } else {
            btn.removeAttribute("aria-disabled");
        }
    }

    function announce(msg) {
        document.getElementById("report-announcer").textContent = msg;
    }

    function showStatus(msg) {
        document.getElementById("status-text").textContent = msg;
        document.getElementById("status-area").hidden = false;
    }

    function hideStatus() {
        document.getElementById("status-area").hidden = true;
    }

    function showError(err) {
        hideStatus();
        setBuilding(false);
        announce("");
        // #error-area is an alert region that is always on the page; adding
        // the message to it is what gets the message read out.
        const message = document.createElement("div");
        message.id = ERROR_ID;
        message.className = "alert alert-danger error-message";
        message.textContent = typeof err === "string" ? err : String(err);
        document.getElementById("error-area").replaceChildren(message);
    }

    function clearError() {
        document.getElementById("error-area").replaceChildren();
        select.removeAttribute("aria-invalid");
        select.removeAttribute("aria-describedby");
    }

    function handleFetchError(response) {
        if (!response.ok) {
            return response.text().then((text) => {
                throw new Error(`Server error ${response.status}: ${text}`);
            });
        }
        return response;
    }
})();


// -------------------------------------------------------------------------
// Auto-generate if assignment_id was passed as a query parameter.
// Scripts in {% block js %} run after the DOM is ready, so no need to
// wait for DOMContentLoaded — just run directly.
// -------------------------------------------------------------------------
if (window.AUTO_ASSIGNMENT_ID) {
    const sel = document.getElementById("assignment-select");
    sel.value = String(window.AUTO_ASSIGNMENT_ID);
    window.updateDownloadSubmissions();
    if (sel.value) {
        window.generateReport();
    }
}
