// ***********************************************************************
// |docname| - The code highlighter on its own, for pages without Runestone
// ***********************************************************************
// Webpack builds this into ``prefix-code-highlight.js``, which a page such
// as a slideshow loads instead of the Runestone bundle:
//
// .. code-block:: html
//
//     <script src="prefix-code-highlight.js" data-color-scheme="light"></script>
//
// It colors the page's marked code (see ``codehighlight.js``) once the page
// has loaded, fetching each language from beside the script as it needs it.
// ``data-color-scheme="light"`` keeps code light for a page with no dark
// mode; without it, code follows the page as on a book page. Code added
// later can be colored with ``window.runestoneCodeHighlight.highlightCodeUnder``.
"use strict";

import { setColorScheme } from "./codehighlight.js";
import { highlightCodeUnder } from "./highlight_code_under.js";

const script = document.currentScript;
if (script?.dataset.colorScheme) {
    setColorScheme(script.dataset.colorScheme);
}

function highlightPage() {
    highlightCodeUnder(document);
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", highlightPage);
} else {
    highlightPage();
}

window.runestoneCodeHighlight = { highlightCodeUnder, setColorScheme };
