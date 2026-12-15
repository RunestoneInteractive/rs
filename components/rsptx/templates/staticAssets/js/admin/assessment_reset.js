/* Reset student assessment (admin/instructor/assessment_reset.html)

   The page leaves out the Reset button when there is no student or no
   timed assessment to choose, so there is nothing to wire up then.

   The button is never disabled: a disabled button cannot be reached by
   keyboard, and pressing it while a reset is under way would drop focus
   to the top of the page.  A missing choice is reported next to its list
   instead, and presses during a reset are ignored.

   Screen readers hear progress and success through #reset-status
   (role="status") and failures through #reset-error (role="alert"). */

(function () {
    "use strict";

    const resetBtn = document.getElementById("resetBtn");
    if (!resetBtn) return;

    const studentSelect = document.getElementById("studentSelect");
    const assessmentSelect = document.getElementById("assessmentSelect");
    const statusArea = document.getElementById("reset-status");
    const errorArea = document.getElementById("reset-error");
    const missing = [
        [studentSelect, "Choose a student to reset."],
        [assessmentSelect, "Choose an assessment to reset."],
    ];

    let resetting = false;

    window.performReset = async function () {
        if (resetting) return;

        clearResult();
        let first = null;
        for (const [select, message] of missing) {
            if (!select.value) {
                showFieldError(select, message);
                first = first || select;
            }
        }
        if (first) {
            first.focus();
            return;
        }

        const studentId = studentSelect.value;
        const assessmentName = assessmentSelect.value;
        const studentName = selectedText(studentSelect);
        const assessmentDisplayName = selectedText(assessmentSelect);

        const confirmMessage = `Are you sure you want to reset "${assessmentDisplayName}" for student "${studentName}"?\n\nThis will permanently delete all their progress and answers for this assessment. This action cannot be undone.`;
        if (!confirm(confirmMessage)) {
            return;
        }

        setResetting(true);
        showStatus(`Resetting "${assessmentDisplayName}" for ${studentName}…`);

        try {
            const data = await postReset({
                student_username: studentId,
                assessment_name: assessmentName,
            });
            if (data.success) {
                showStatus(
                    `Reset "${assessmentDisplayName}" for ${studentName}. ` +
                        "They can now start it again.",
                    true
                );
                studentSelect.selectedIndex = -1;
                assessmentSelect.selectedIndex = -1;
            } else {
                showError(
                    "Error resetting assessment: " +
                        (data.message || `the server refused it (status ${data.status}).`)
                );
            }
        } catch (error) {
            showError(`Error resetting assessment: ${error.message}`);
        } finally {
            setResetting(false);
        }
    };

    // Choosing from a list answers the error next to it.
    for (const [select] of missing) {
        select.addEventListener("change", () => {
            if (select.value) clearFieldError(select);
        });
    }

    /**
     * POST the reset.  The server answers in JSON, failures included; any
     * other reply (an expired login sends back a page) gets a message
     * that says what to do, rather than a JSON parse error.
     */
    async function postReset(body) {
        const response = await fetch("/admin/instructor/reset_assessment", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const type = response.headers.get("Content-Type") || "";
        if (!type.includes("application/json")) {
            throw new Error(
                `the server sent an unexpected reply (status ${response.status}). ` +
                    "Reload the page, logging in again if asked, and try again."
            );
        }
        const data = await response.json();
        return { status: response.status, success: data.success, message: data.message };
    }

    function selectedText(select) {
        return select.options[select.selectedIndex].text.trim();
    }

    function setResetting(on) {
        resetting = on;
        if (on) {
            resetBtn.setAttribute("aria-disabled", "true");
        } else {
            resetBtn.removeAttribute("aria-disabled");
        }
    }

    function showFieldError(select, message) {
        const error = document.getElementById(`${select.id}-error`);
        error.textContent = message;
        error.hidden = false;
        select.setAttribute("aria-invalid", "true");
        select.setAttribute("aria-describedby", error.id);
    }

    function clearFieldError(select) {
        const error = document.getElementById(`${select.id}-error`);
        error.textContent = "";
        error.hidden = true;
        select.removeAttribute("aria-invalid");
        select.removeAttribute("aria-describedby");
    }

    /** Progress, or with done set, the success box; both are announced. */
    function showStatus(message, done = false) {
        const box = document.createElement("p");
        box.className = done ? "alert alert-success reset-message" : "reset-progress";
        box.textContent = message;
        statusArea.replaceChildren(box);
    }

    function showError(message) {
        statusArea.replaceChildren();
        // #reset-error is an alert region that is always on the page;
        // adding the message to it is what gets it read out.
        const box = document.createElement("p");
        box.className = "alert alert-danger reset-message";
        box.textContent = message;
        errorArea.replaceChildren(box);
    }

    function clearResult() {
        statusArea.replaceChildren();
        errorArea.replaceChildren();
    }
})();
