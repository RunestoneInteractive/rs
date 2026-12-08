// ---------------------------------------------------------------------------
// Server-supplied eBookConfig values (issue #1392)
//
// A PreTeXt page served by a Runestone server sets ``ebook_config_override``
// right after the book template's own eBookConfig assignments.  The server is
// the authority for those values (course, user, activities, ...), so they win
// over whatever the template wrote.  This runs when the module is evaluated;
// bookfuncs.js imports it first so it happens before anything reads
// eBookConfig.
// ---------------------------------------------------------------------------
export function applyEbookConfigOverride() {
    const override = window.ebook_config_override;
    if (override && typeof override === "object") {
        window.eBookConfig = Object.assign(window.eBookConfig || {}, override);
    }
}
applyEbookConfigOverride();
