/**
 * report_table.js — read-only tables for the instructor reports
 *
 * Renders an array of row objects (all with the same keys) as a <table>
 * inside a scrolling box whose header row and first column(s) stay in view.
 * Pages that use it load css/report_table.css.
 *
 *   renderReportTable(container, data, {
 *       caption: "...",               // read by screen readers only
 *       headerLabel: (key) => text,   // header text; defaults to the key
 *       headerHref: (key) => url,     // link a column header; null for none
 *       cellClass: (key, value) => cls,  // extra class for a cell; null for none
 *       cellText: (key, value) => text,  // what a cell shows, as text or a Node;
 *                                     // defaults to the value
 *       pinnedColumns: 3,             // columns kept in view on the left; default 1
 *   });
 *
 * Numeric cells are right-aligned. Values are always inserted as text.
 * Header links open in a new tab, which screen readers are told.
 *
 * The first column is always pinned, and wraps rather than growing past
 * about half the screen.  A further pinned column is left to scroll when
 * pinning it would cover more than half the box: on a phone, a pinned
 * column that wide would leave no room to see the rest.
 */

(function () {
    "use strict";

    window.renderReportTable = function (container, data, opts) {
        opts = opts || {};
        var keys = Object.keys(data[0]);

        var pinned = opts.pinnedColumns || 1;

        var table = document.createElement("table");
        if (opts.caption) {
            var caption = table.createCaption();
            caption.className = "sr-only";
            caption.textContent = opts.caption;
            // aria-label names only an element with a role.
            container.setAttribute("role", "region");
            container.setAttribute("aria-label", opts.caption);
        }

        var headRow = table.createTHead().insertRow();
        keys.forEach(function (k, i) {
            var th = document.createElement("th");
            th.scope = "col";
            var label = opts.headerLabel ? opts.headerLabel(k) : k;
            var href = opts.headerHref ? opts.headerHref(k) : null;
            var target = th;
            if (href) {
                target = document.createElement("a");
                target.href = href;
                target.target = "_blank";
                th.appendChild(target);
            }
            setText(target, label, i < pinned);
            if (href) {
                var note = document.createElement("span");
                note.className = "sr-only";
                note.textContent = " (opens in a new tab)";
                target.appendChild(note);
            }
            headRow.appendChild(th);
        });

        var body = table.createTBody();
        data.forEach(function (record) {
            var row = body.insertRow();
            keys.forEach(function (k, i) {
                var value = record[k];
                var cell;
                if (i === 0) {
                    cell = document.createElement("th");
                    cell.scope = "row";
                    row.appendChild(cell);
                } else {
                    cell = row.insertCell();
                }
                var text = opts.cellText
                    ? opts.cellText(k, value)
                    : value === null || value === undefined
                    ? ""
                    : String(value);
                setText(cell, text, i < pinned);
                if (typeof value === "number") cell.classList.add("num");
                var extra = opts.cellClass ? opts.cellClass(k, value) : null;
                if (extra) cell.classList.add(extra);
            });
        });

        // A scrollable region must be reachable by keyboard to be scrolled.
        container.tabIndex = 0;
        container.classList.add("report-table");
        container.replaceChildren(table);
        pinColumns(container, table, pinned);
    };

    // A cell that may be pinned holds its text in a .report-label, whose
    // max-width (report_table.css) makes a long label wrap.  Table cells
    // themselves ignore max-width.
    function setText(cell, text, pinnable) {
        var target = cell;
        if (pinnable) {
            target = document.createElement("span");
            target.className = "report-label";
            cell.appendChild(target);
        }
        if (text instanceof Node) {
            target.appendChild(text);
        } else {
            target.textContent = text;
        }
    }

    // The first column is pinned by CSS alone. Each further pinned column
    // sits where the ones before it end, which is only known after layout.
    function pinColumns(container, table, count) {
        var left = 0;
        var headers = table.tHead.rows[0].cells;
        var room = container.clientWidth / 2;
        for (var col = 1; col < count && col < headers.length; col++) {
            left += headers[col - 1].offsetWidth;
            if (left + headers[col].offsetWidth > room) break;
            for (var r = 0; r < table.rows.length; r++) {
                var cell = table.rows[r].cells[col];
                cell.classList.add("pinned");
                cell.style.left = left + "px";
            }
        }
    }

    // CSV text for the same row objects, header row first.
    window.reportTableCSV = function (data) {
        var keys = Object.keys(data[0]);
        var rows = [keys].concat(
            data.map(function (record) {
                return keys.map(function (k) {
                    return record[k];
                });
            })
        );
        return rows
            .map(function (row) {
                return row
                    .map(function (cell) {
                        var s = cell == null ? "" : String(cell);
                        if (s.indexOf(",") !== -1 || s.indexOf('"') !== -1 || s.indexOf("\n") !== -1) {
                            return '"' + s.replace(/"/g, '""') + '"';
                        }
                        return s;
                    })
                    .join(",");
            })
            .join("\n");
    };
})();
