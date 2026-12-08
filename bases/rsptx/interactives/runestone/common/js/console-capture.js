// ---------------------------------------------------------------------------
// Console capture for problem reports
//
// The browser gives page scripts no way to read what is already in the devtools
// console, so we buffer console output ourselves from the moment this module is
// evaluated.  The buffer is written through to sessionStorage (debounced, and
// again on pagehide) so the "Report a Problem" form can always read it back
// into a hidden field, letting recent log output and uncaught errors ride along
// with the report.  We can't rely on stashing it only when the Problem Report
// link is clicked: a beforeunload "Leave site?" prompt (e.g. from timed exams)
// can get in the way of that.
//
// The key is read back by components/rsptx/templates/admin/problem_report.html.
// ---------------------------------------------------------------------------
export const RS_CONSOLE_LOG_KEY = "rs_console_log";
const RS_LOG_BUFFER_MAX = 200;
const RS_LOG_PERSIST_DELAY_MS = 500;
const rsConsoleBuffer = [];
let rsPersistTimer = null;

/** Recent buffered console output, newest last, as a single string. */
export function rsGetConsoleLog() {
    return rsConsoleBuffer.join("\n");
}

/** Write the buffer to sessionStorage now, cancelling any pending write. */
export function rsPersistConsoleLog() {
    if (rsPersistTimer) {
        clearTimeout(rsPersistTimer);
        rsPersistTimer = null;
    }
    try {
        sessionStorage.setItem(RS_CONSOLE_LOG_KEY, rsGetConsoleLog());
    } catch (e) {
        // sessionStorage may be unavailable (e.g. private mode) or full; the
        // report form simply won't be prefilled with the log.
    }
}

function rsSchedulePersist() {
    if (!rsPersistTimer) {
        rsPersistTimer = setTimeout(
            rsPersistConsoleLog,
            RS_LOG_PERSIST_DELAY_MS,
        );
    }
}

function rsFormatLogArg(arg) {
    if (typeof arg === "string") return arg;
    if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
    try {
        return JSON.stringify(arg);
    } catch (e) {
        return String(arg);
    }
}

function rsRecordLog(level, args) {
    try {
        const line = `[${level}] ${Array.from(args).map(rsFormatLogArg).join(" ")}`;
        rsConsoleBuffer.push(line);
        if (rsConsoleBuffer.length > RS_LOG_BUFFER_MAX) rsConsoleBuffer.shift();
        rsSchedulePersist();
    } catch (e) {
        // Never let log capture throw and break the page.
    }
}

(function installConsoleCapture() {
    if (window.__rsConsoleCaptureInstalled) return;
    window.__rsConsoleCaptureInstalled = true;
    for (const level of ["log", "info", "warn", "error"]) {
        const orig = console[level] ? console[level].bind(console) : null;
        console[level] = function (...args) {
            rsRecordLog(level, args);
            if (orig) orig(...args);
        };
    }
    // console.log() never sees uncaught errors or rejected promises, so listen
    // for those directly.
    window.addEventListener("error", (e) => {
        if (e.message) {
            rsRecordLog("uncaught", [
                `${e.message} @ ${e.filename || "?"}:${e.lineno || "?"}`,
            ]);
        }
    });
    window.addEventListener("unhandledrejection", (e) => {
        rsRecordLog("promise", [rsFormatLogArg(e.reason)]);
    });
    // Catch anything logged inside the debounce window before we navigate away.
    window.addEventListener("pagehide", rsPersistConsoleLog);
})();
