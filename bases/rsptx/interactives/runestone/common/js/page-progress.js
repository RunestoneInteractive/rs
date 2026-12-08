// ---------------------------------------------------------------------------
// Page progress bar
//
// The "You have attempted N of M activities on this page" bar, which pages it
// appears on, and the reading score sent when a reading assignment's page is
// complete. runestonebase.js calls ``pageProgressTracker.updateProgress`` as
// activities are answered.
// ---------------------------------------------------------------------------

// Navigation and reference pages rather than content: they carry no activities,
// so they get no progress bar, no completion button and no highlighting. Keep
// this as the single list -- it used to be spelled out separately in
// user-highlights.js and the sphinx progress template, and the copies had
// drifted apart (genindex.html was missing here, which left a progress bar on
// the Book Index page).
export const NON_CONTENT_PAGES = [
    "index.html",
    "genindex.html",
    "toctree.html",
    "toc.html",
    "navhelp.html",
    "assignments.html",
    "Exercises.html",
    "search.html",
];

export function isCourseStarted() {
    let startDate = eBookConfig.termStartDate; // format is "2026-09-22"
    if (!startDate) {
        return false;
    }
    let today = new Date();
    let start = new Date(startDate);
    return today >= start;
}

export function courseNotStartedMessage() {
    const formattedDate = new Date(
        eBookConfig.termStartDate,
    ).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
    });
    return (
        "Course has not started yet. Progress will be tracked starting on " +
        formattedDate
    );
}

/** True when pathname names one of the NON_CONTENT_PAGES. */
export function isNonContentPage(pathname = window.location.pathname) {
    let page = pathname.split("/").pop().toLowerCase();
    return NON_CONTENT_PAGES.some((p) => p.toLowerCase() === page);
}

/**
 * True when pathname is a book page the server keeps reading progress for:
 * a subchapter. The interactives also load on assignment pages, and a
 * PreTeXt book's root, part, chapter, introduction and front matter pages
 * are not subchapters either; asking the progress endpoints about any of
 * them only earns a 422.
 */
export function isSubchapterPage(
    pathname = window.location.pathname,
    activities = window.eBookConfig?.activities,
) {
    if (!pathname.includes("/books/published/") || isNonContentPage(pathname)) {
        return false;
    }
    // serve_page sends the chapter it found for the page, null when the page
    // is not a subchapter. Pages rendered by an older server don't send it.
    return (
        !(activities && "page_chapter" in activities) ||
        !!activities.page_chapter
    );
}

/**
 * Build the activity dictionary for the progress bar by scanning the page.
 *
 * This is the fallback used when the server did not send activity counts --
 * i.e. when nobody is logged in and the page is being browsed.  The keys are
 * the div_ids that ``updateProgress`` increments, so they have to be the ids of
 * the elements carrying ``data-component``.  Those are not always the first
 * child of the ``.runestone`` wrapper: PreTeXt, for instance, emits an
 * ``exercise-statement`` div ahead of the component for multiple choice
 * questions.  Keying off the first child in that case gave every such question
 * on the page the same empty key, so eight exercises counted as one.
 *
 * @param {ParentNode} root - where to look; defaults to the whole document.
 * @returns {Object} activity ids mapped to 0, plus the ``page`` pseudo-activity.
 */
export function countActivitiesInPage(root = document) {
    let activities = { page: 0 };
    root.querySelectorAll(".runestone").forEach(function (e, index) {
        // A component may be the wrapper itself or somewhere inside it. Nested
        // parts of a component (mchoice answers, feedback) also carry
        // data-component, but querySelector returns the outermost match first.
        let component = e.matches("[data-component]")
            ? e
            : e.querySelector("[data-component]");
        let id = component?.id || e.firstElementChild?.id;
        // Without an id we cannot match this activity to a completion event,
        // but it is still one activity: give it a key of its own so it is not
        // folded together with every other unidentified one on the page.
        activities[id || `unidentified-activity-${index}`] = 0;
    });
    return activities;
}

/** The page's "Mark as Completed" button, if it has not been clicked yet. */
function unmarkedCompletionButton() {
    const cb = document.getElementById("completionButton");
    if (cb && cb.textContent?.toLowerCase() === "mark as completed") {
        return cb;
    }
    return null;
}

export class PageProgressBar {
    constructor(actDict) {
        this.possible = 0;
        // The page itself counts as one item and is attempted as soon as it is
        // opened. That is what lets a page with no activities on it still be
        // completed.
        this.total = 1;
        // page_chapter rides along for isSubchapterPage; it is not an
        // activity. Copy rather than delete so that check still sees it.
        if (actDict && "page_chapter" in actDict) {
            actDict = { ...actDict };
            delete actDict.page_chapter;
        }
        if (actDict && "assignment_spec" in actDict) {
            this.assignment_spec = actDict.assignment_spec;
            delete actDict.assignment_spec;
        }
        if (actDict && Object.keys(actDict).length > 0) {
            this.activities = actDict;
        } else {
            this.activities = countActivitiesInPage();
        }
        // Both dicts are expected to carry a `page` entry for the page itself:
        // countActivitiesInPage() adds one, and the server sends the page's own
        // question row under that key. Older servers keyed that row by its
        // question name instead, which made the page look like an extra
        // activity; nothing we can do about that here, but keep the fallback so
        // a server that sends no page entry at all still lines up.
        if (!("page" in this.activities)) {
            this.activities.page = 1;
        }
        this.calculateProgress();
        // Hide the progress bar on navigation pages, which have no activities.
        if (isNonContentPage()) {
            const scprogresscontainer = document.getElementById(
                "scprogresscontainer",
            );
            if (scprogresscontainer) scprogresscontainer.style.display = "none";
        }
        this.renderProgress();
    }

    calculateProgress() {
        for (let k in this.activities) {
            if (k !== undefined) {
                this.possible++;
                if (this.activities[k] > 0) {
                    this.total++;
                }
            }
        }
    }

    get activitiesAttempted() {
        return Math.max(this.total, 0);
    }

    get activitiesPossible() {
        return Math.max(this.possible, 0);
    }

    get percentComplete() {
        return (100 * this.total) / this.possible;
    }

    /** Write the attempted/possible counts beside the bar. */
    renderCounts() {
        const scprogresstotal = document.getElementById("scprogresstotal");
        if (scprogresstotal)
            scprogresstotal.textContent = this.activitiesAttempted;
        const scprogressposs = document.getElementById("scprogressposs");
        if (scprogressposs)
            scprogressposs.textContent = this.activitiesPossible;
    }

    renderProgress() {
        const value = this.percentComplete;
        this.renderCounts();
        let progressText = document.getElementById("scprogress-activity-count");
        // Warn if course not started
        if (progressText && !isCourseStarted()) {
            progressText.appendChild(
                document.createTextNode(courseNotStartedMessage()),
            );
        }
        // Replace #subchapterprogress div with a native <progress> element if not already done
        let subchapterprogress = document.getElementById("subchapterprogress");
        if (subchapterprogress && subchapterprogress.tagName !== "PROGRESS") {
            const progressElem = document.createElement("progress");
            progressElem.id = "subchapterprogress";
            progressElem.max = 100;
            progressElem.value = value;
            // Copy over any classes from the old div
            progressElem.className = subchapterprogress.className;
            subchapterprogress.replaceWith(progressElem);
            subchapterprogress = progressElem;
        } else if (subchapterprogress) {
            subchapterprogress.max = 100;
            subchapterprogress.value = value;
        }
        if (this.assignment_spec) {
            this.sendReadingScoreIfAlreadyComplete();
        }
        if (!eBookConfig.isLoggedIn && subchapterprogress) {
            subchapterprogress.classList.add("loggedout");
        }
    }

    /**
     * If the user has completed all activities, send the reading score.
     * This handles the case where there are no activities on the page or
     * where the user completed activities on the assignment page and now
     * is viewing the reading page.
     */
    sendReadingScoreIfAlreadyComplete() {
        // activities_required counts activities the reader completes, so
        // compare against activitiesAttempted rather than total -- total
        // includes the page itself, which used to send the reading score
        // one activity early.
        let completeActivities = this.activitiesAttempted;
        let requiredActivities = this.assignment_spec.activities_required;
        if (requiredActivities === null || requiredActivities === undefined) {
            // Nothing specific is required on this page, so opening it is
            // enough. Record how many activities are here for the check in
            // updateProgress().
            requiredActivities = 0;
            this.assignment_spec.activities_required = this.activitiesPossible;
        }
        if (completeActivities >= requiredActivities) {
            this.sendCompletedReadingScore().then(() => {
                console.log("Reading score sent for page");
                // wait a tick then mark the page complete
                // this is needed to let the progress bar update before marking complete
                setTimeout(() => {
                    unmarkedCompletionButton()?.click();
                }, 500);
            });
        }
    }

    updateProgress(div_id) {
        this.activities[div_id]++;
        // Only update the progress bar on the first interaction with an object.
        if (this.activities[div_id] !== 1) {
            return;
        }
        this.total++;
        const val = this.percentComplete;
        this.renderCounts();
        const subchapterprogress =
            document.getElementById("subchapterprogress");
        if (subchapterprogress && subchapterprogress.tagName === "PROGRESS") {
            subchapterprogress.value = val;
        }
        if (
            this.assignment_spec &&
            this.assignment_spec.activities_required !== null &&
            this.activitiesAttempted >= this.assignment_spec.activities_required
        ) {
            console.log("Required activities completed");
            this.sendCompletedReadingScore().then(() => {
                console.log("Reading score sent");
            });
        }
        if (val == 100.0) {
            const cb = unmarkedCompletionButton();
            if (cb && typeof cb.click === "function") {
                cb.click();
            }
        }
    }

    async sendCompletedReadingScore() {
        let request = new Request(
            `${eBookConfig.new_server_prefix}/logger/update_reading_score`,
            {
                method: "POST",
                body: JSON.stringify({ ...this.assignment_spec }),
                headers: new Headers({
                    "Content-type": "application/json; charset=utf-8",
                    Accept: "application/json",
                }),
            },
        );
        try {
            let response = await fetch(request);
            if (!response.ok) {
                console.error(
                    `Failed to send reading score! ${response.statusText}`,
                );
            }
            await response.json();
        } catch (e) {
            console.error(`Error sending reading score ${e}`);
        }
    }
}

// The page's tracker, replaced by initPageProgress() once the page is set up.
// Until then it is a plain object, which callers check for.
export let pageProgressTracker = {};

/** Create the progress bar for this page from the server's activity counts. */
export function initPageProgress(activities) {
    pageProgressTracker = new PageProgressBar(activities);
    return pageProgressTracker;
}
