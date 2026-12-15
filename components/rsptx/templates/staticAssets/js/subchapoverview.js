/**
 * subchapoverview.js — Chapter Summary Report frontend logic
 *
 * Flow:
 *  1. Instructor selects chapter + report type, clicks "Generate Report"
 *  2. POST /analytics/subchapoverview/generate → receives task_id
 *  3. Poll GET /analytics/subchapoverview/result/{task_id} every 2s
 *  4. On complete: render the table, show CSV download button
 *  5. On error: show error message
 *
 * Screen readers hear each step through #report-announcer, and errors
 * through #error-area (role="alert").
 */

(function () {
    "use strict";

    const POLL_INTERVAL_MS = 2000;
    // The columns before the students', as analytics.py names them.  Every
    // other column is a student.
    const LABEL_COLUMNS = ["Section", "Activities", "Exercise"];
    // The columns that say which row is which, kept in view while scrolling.
    const ROW_HEADERS = new Set(["Section", "Exercise"]);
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

    let currentTaskId = null; // task_id currently being polled
    let pollTimer = null;     // setInterval handle
    let building = false;     // a report is being built
    let request = null;       // what was asked for, for the caption

    // -------------------------------------------------------------------------
    // Public entry point — called by the Generate Report button
    // -------------------------------------------------------------------------
    window.generateReport = function () {
        // The button stays enabled, so it keeps focus; repeat presses are
        // ignored instead.
        if (building) return;

        const select = document.getElementById("chapter-select");
        const kind = document.querySelector('input[name="tablekind"]:checked');
        request = {
            chapter: select.value,
            chapterName: select.options[select.selectedIndex].text.trim(),
            tablekind: kind.value,
            reportName: kind.parentElement.textContent.trim(),
        };

        resetUI();
        setBuilding(true);
        showStatus("Submitting report request\u2026");
        announce(`Building the ${request.reportName} report for ${request.chapterName}\u2026`);

        fetch("/admin/analytics/subchapoverview/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chapter: request.chapter, tablekind: request.tablekind }),
        })
            .then(handleFetchError)
            .then((res) => res.json())
            .then((data) => {
                currentTaskId = data.task_id;
                showStatus("Building report\u2026");
                pollTimer = setInterval(pollResult, POLL_INTERVAL_MS);
            })
            .catch(showError);
    };

    // -------------------------------------------------------------------------
    // Public entry point — called by the Download CSV button
    // -------------------------------------------------------------------------
    window.downloadCSV = function () {
        if (!currentTaskId) return;
        window.location.href = `/admin/analytics/subchapoverview/csv/${currentTaskId}`;
    };

    // -------------------------------------------------------------------------
    // Polling
    // -------------------------------------------------------------------------
    function pollResult() {
        if (!currentTaskId) return;

        fetch(`/admin/analytics/subchapoverview/result/${currentTaskId}`)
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
                // else status === "pending" — keep polling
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
            showError("No data found for the selected chapter and report type.");
            return;
        }

        const keys = Object.keys(data[0]);
        const labels = keys.filter((k) => LABEL_COLUMNS.includes(k));
        const students = keys.length - labels.length;
        const rowNoun = keys.includes("Exercise") ? "exercise" : "section";

        document.getElementById("results-area").style.display = "block";
        const summary = `${plural(data.length, rowNoun)}, ${plural(students, "student")}`;
        document.getElementById("row-count").textContent = summary;

        renderReportTable(document.getElementById("report-table"), data, {
            caption:
                `${request.reportName} for ${request.chapterName}: ` +
                `one row per ${rowNoun}, one column per student`,
            pinnedColumns: keys.filter((k) => ROW_HEADERS.has(k)).length || 1,
            headerHref(k) {
                if (labels.includes(k)) return null;
                // Student labels are formatted as "Last, First (username)".
                // Extract the username from the trailing parentheses for the link.
                const match = k.match(/\(([^)]+)\)$/);
                const sid = match ? match[1] : k;
                return `/admin/analytics/student_detail?sid=${encodeURIComponent(sid)}`;
            },
            cellText(k, value) {
                if (value === null || value === undefined) return "";
                if (typeof value === "string" && ISO_UTC.test(value)) {
                    return TIME_FORMAT.format(new Date(value));
                }
                return String(value);
            },
        });
        announce(`${request.reportName} report ready: ${summary}.`);
    }

    // -------------------------------------------------------------------------
    // UI helpers
    // -------------------------------------------------------------------------
    function plural(n, noun) {
        return `${n} ${noun}${n === 1 ? "" : "s"}`;
    }

    function resetUI() {
        stopPolling();
        document.getElementById("results-area").style.display = "none";
        document.getElementById("error-area").replaceChildren();
        document.getElementById("report-table").replaceChildren();
        currentTaskId = null;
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
        message.className = "alert alert-danger error-message";
        message.textContent = typeof err === "string" ? err : String(err);
        document.getElementById("error-area").replaceChildren(message);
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
