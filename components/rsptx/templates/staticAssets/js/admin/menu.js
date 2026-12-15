/* Instructor dashboard (admin/instructor/menu.html) */

// Each .accordion is an h2 holding the .accordion-header button, then the
// .accordion-content it opens.  aria-expanded tells screen readers whether
// a section is open; admin.css hides a closed section with
// visibility: hidden, which also takes its links out of the Tab order.

function accordionContent(header) {
    return header.closest(".accordion").querySelector(".accordion-content");
}

function setAccordionOpen(header, open) {
    header.classList.toggle("active", open);
    header.setAttribute("aria-expanded", open ? "true" : "false");
    accordionContent(header).classList.toggle("active", open);
}

function toggleAccordion(header) {
    setAccordionOpen(header, !header.classList.contains("active"));
    updateToggleAllButton();
}

function toggleAllAccordions() {
    const allHeaders = document.querySelectorAll(".accordion-header");
    const anyOpen = Array.from(allHeaders).some((h) =>
        h.classList.contains("active")
    );
    allHeaders.forEach((h) => setAccordionOpen(h, !anyOpen));
    updateToggleAllButton();
}

function updateToggleAllButton() {
    const btn = document.getElementById("toggleAllBtn");
    const allHeaders = document.querySelectorAll(".accordion-header");
    const anyOpen = Array.from(allHeaders).some((h) =>
        h.classList.contains("active")
    );

    btn.textContent = anyOpen ? "Hide All Sections" : "Show All Sections";
}

// Placeholder handlers for features that need implementation
function showExerciseMetrics() {
    alert("Exercise metrics feature coming soon!");
}

function showLTISetup() {
    window.location.href = "/admin/instructor/lti_config";
}

// Point each toggle at the section it controls, then open the first one.
document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll(".accordion-header").forEach((header, i) => {
        const content = accordionContent(header);
        if (!content.id) {
            content.id = `menu-section-${i + 1}`;
        }
        header.setAttribute("aria-controls", content.id);
    });

    const firstAccordion = document.querySelector(".accordion-header");
    if (firstAccordion) {
        toggleAccordion(firstAccordion);
    }
    updateToggleAllButton();
});
