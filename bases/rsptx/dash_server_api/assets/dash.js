// Clientside callbacks shared by the visualization pages. Dash loads every
// .js file in assets/ automatically; pages call these through
// ClientsideFunction(namespace="rs", ...).  Below them are page-wide
// accessibility fixes for Dash's own components.

window.dash_clientside = Object.assign({}, window.dash_clientside, {
    rs: {
        /**
         * Mirror the page's selections into the query string so a reload,
         * bookmark or shared link restores them.
         *
         * Called with one argument per selection control, then the list of
         * query-string names for those controls (a dcc.Store). Uses
         * replaceState rather than a dcc.Location: a Location change would
         * re-run Dash's page router and rebuild the page, and pushState would
         * make Back step through every dropdown change.
         */
        syncQuery: function (...args) {
            const names = args.pop() || [];
            const params = new URLSearchParams(window.location.search);
            names.forEach((name, i) => {
                const value = args[i];
                if (value === null || value === undefined || value === "") {
                    params.delete(name);
                } else {
                    params.set(name, value);
                }
            });
            const query = params.toString();
            const url =
                window.location.pathname +
                (query ? "?" + query : "") +
                window.location.hash;
            window.history.replaceState(window.history.state, "", url);
            return window.dash_clientside.no_update;
        },

        /**
         * "Updated 10:42 AM" on the reader's own clock, once there are
         * results to date.
         */
        updatedAt: function (children) {
            const empty =
                children === null ||
                children === undefined ||
                (Array.isArray(children) && children.length === 0);
            if (empty) {
                return "";
            }
            const time = new Date().toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
            });
            return "Updated " + time;
        },

        /**
         * What a screen reader hears when results arrive: the paragraphs the
         * results open with ("2 questions · 4 students enrolled", the late
         * work policy, or "There are no questions on this page."), as hidden
         * text in the page's status paragraph.  That paragraph shows
         * "Counting answers…" while the job runs and is emptied when it
         * ends, so the text changes, and is read, on every Refresh.
         */
        announceResults: function (children) {
            const items = Array.isArray(children) ? children : [children];
            const sentences = [];
            for (const item of items) {
                const text = item && item.type === "P" && item.props.children;
                if (typeof text !== "string") {
                    break;
                }
                const sentence = text.replace(/ · /g, ", ");
                sentences.push(sentence.endsWith(".") ? sentence : sentence + ".");
            }
            if (sentences.length === 0) {
                return "";
            }
            return {
                namespace: "dash_html_components",
                type: "Span",
                props: {
                    children: sentences.join(" "),
                    className: "visually-hidden",
                },
            };
        },
    },
});

// ---------------------------------------------------------------------------
// Accessibility fixes for Dash's own components.  These work on the DOM, from
// document-level listeners, so they cover every page and survive re-renders.
// ---------------------------------------------------------------------------

(function () {
    /**
     * The .dash-field of a dropdown built by controls.dropdown_field, which
     * carries data-search-noun and a .dash-search-status live region.
     */
    function searchField(el) {
        return el.closest(".dash-field[data-search-noun]");
    }

    // ----- Dropdown search boxes -----
    // Dash's search box is named only by its "Search" placeholder, and nothing
    // tells a screen reader how many options are left as you type.

    const searchTimers = new WeakMap();

    function matchMessage(noun, count) {
        if (count === null) {
            return `100 or more ${noun}s match.`;
        }
        if (count === 0) {
            return `No ${noun}s match.`;
        }
        if (count === 1) {
            return `1 ${noun} matches.`;
        }
        return `${count} ${noun}s match.`;
    }

    /** How many options the open dropdown shows; null for "100 or more". */
    function shownOptions(box) {
        const content = box.closest(".dash-dropdown-content");
        const listbox = content && content.querySelector('[role="listbox"]');
        if (!listbox) {
            return 0;
        }
        // Dash virtualizes a list of 100 or more, so only some are in the DOM.
        if (listbox.querySelector(".dash-options-list-virtualized")) {
            return null;
        }
        return listbox.querySelectorAll('[role="option"]').length;
    }

    /**
     * Announce the match count half a second after typing stops, once Dash
     * has filtered the list (the same delay as match_announcer.js).
     */
    function scheduleAnnouncement(box) {
        const field = searchField(box);
        const status = field && field.querySelector(".dash-search-status");
        if (!status) {
            return;
        }
        clearTimeout(searchTimers.get(field));
        searchTimers.set(
            field,
            setTimeout(() => {
                if (!box.isConnected || box.value.trim() === "") {
                    status.textContent = "";
                    return;
                }
                status.textContent = matchMessage(
                    field.dataset.searchNoun,
                    shownOptions(box)
                );
            }, 500)
        );
    }

    /** Name a search box as it appears ("Search chapters"). */
    function setUpSearchBoxes(root) {
        const boxes = root.matches(".dash-dropdown-search")
            ? [root]
            : root.querySelectorAll(".dash-dropdown-search");
        boxes.forEach((box) => {
            const field = searchField(box);
            if (!field || box.hasAttribute("aria-label")) {
                return;
            }
            box.setAttribute("aria-label", `Search ${field.dataset.searchNoun}s`);
            // Typing on the closed dropdown opens it with the search already
            // filled in, without an input event.
            if (box.value) {
                scheduleAnnouncement(box);
            }
        });
    }

    document.addEventListener("input", (e) => {
        if (e.target.matches(".dash-dropdown-search")) {
            scheduleAnnouncement(e.target);
        }
    });

    // ----- Focus lost to a disabled control -----
    // A background callback's running= disables its controls while the job
    // runs, and the browser then drops focus from a disabled control to the
    // page body: after choosing a section or pressing Refresh, a keyboard
    // user would start again from the top.  Put focus back when the control
    // is enabled again, unless the user has gone somewhere else.

    let lastFocused = null;
    let disabledWhileFocused = null;

    document.addEventListener(
        "focusin",
        (e) => {
            lastFocused = e.target;
        },
        true
    );

    function restoreFocus(records) {
        for (const record of records) {
            const el = record.target;
            if (el.disabled) {
                if (el === lastFocused) {
                    disabledWhileFocused = el;
                }
            } else if (el === disabledWhileFocused) {
                disabledWhileFocused = null;
                const active = document.activeElement;
                if (el.isConnected && (!active || active === document.body)) {
                    el.focus();
                }
            }
        }
    }

    function start() {
        new MutationObserver((records) => {
            for (const record of records) {
                record.addedNodes.forEach((node) => {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        setUpSearchBoxes(node);
                    }
                });
            }
        }).observe(document.body, { childList: true, subtree: true });

        new MutationObserver(restoreFocus).observe(document.body, {
            attributes: true,
            attributeFilter: ["disabled"],
            subtree: true,
        });
    }

    if (document.body) {
        start();
    } else {
        document.addEventListener("DOMContentLoaded", start);
    }
})();
