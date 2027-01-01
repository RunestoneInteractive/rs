/* Editorial page (admin/editor/manage_exercises.html).
   Edit, delete or retire a flagged question, or clear its flag and leave it in
   the book.
   showAlert/postJSON come from admin/common.js.

   The action buttons carry the question in data attributes and are wired up by
   one listener on the list (see the end of this file). Don't go back to inline
   onclick="...('{{ q.name }}')" handlers: a name with a quote in it ends the
   string, because the browser decodes &#39; before it runs the attribute. */

function removeCard(cardId) {
    const card = document.getElementById(cardId);

    if (card) {
        card.remove();
    }
    if (!document.querySelector("#questions .flagged-question")) {
        const list = document.getElementById("questions");

        if (list) {
            list.insertAdjacentHTML(
                "afterend",
                '<p id="no-questions">No questions are currently flagged for review.</p>'
            );
            list.remove();
        }
    }
}

async function postQuestionAction(url, qname, baseCourse, cardId, successMessage) {
    try {
        const data = await postJSON(url, { name: qname, base_course: baseCourse });

        if (data.detail && data.detail.status === "Success") {
            removeCard(cardId);
            showAlert(successMessage, "success");
        } else {
            const message = (data.detail && data.detail.message) || "Unknown error";
            showAlert(message, "error");
        }
    } catch (error) {
        showAlert(`Request failed: ${error.message}`, "error");
    }
}

function deleteQuestion(qname, baseCourse, cardId) {
    if (!confirm(`Really delete ${qname} from ${baseCourse}?`)) {
        return;
    }
    postQuestionAction(
        "/admin/editor/delete_question",
        qname,
        baseCourse,
        cardId,
        `Deleted ${qname}.`
    );
}

function retireQuestion(qname, baseCourse, cardId) {
    if (
        !confirm(
            `Retire ${qname} from ${baseCourse}?\n\n` +
                "It will no longer show up when instructors search for exercises, " +
                "but courses that already assign it keep working."
        )
    ) {
        return;
    }
    postQuestionAction(
        "/admin/editor/retire_question",
        qname,
        baseCourse,
        cardId,
        `Retired ${qname}.`
    );
}

function clearFlag(qname, baseCourse, cardId) {
    postQuestionAction(
        "/admin/editor/clear_flag",
        qname,
        baseCourse,
        cardId,
        `Cleared the review flag on ${qname}.`
    );
}

async function saveQuestionEdit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    let questionJson;

    try {
        questionJson = JSON.parse(form.elements.question_json.value);
    } catch (error) {
        showAlert(`Question JSON is invalid: ${error.message}`, "error");
        return;
    }

    if (questionJson === null || Array.isArray(questionJson) || typeof questionJson !== "object") {
        showAlert("Question JSON must be an object.", "error");
        return;
    }

    if (typeof window.regenerateEditorialQuestionHtml !== "function") {
        showAlert("The Assignment Builder HTML generator is unavailable. Reload and try again.", "error");
        return;
    }

    let htmlsrc;

    try {
        htmlsrc = window.regenerateEditorialQuestionHtml({
            name: form.dataset.questionName,
            questionType: form.dataset.questionType,
            questionJson,
            currentHtml: document.getElementById("question-current-html").value,
        });
    } catch (error) {
        showAlert(`Could not regenerate question HTML: ${error.message}`, "error");
        return;
    }

    try {
        const data = await postJSON(
            `/admin/editor/questions/${form.dataset.questionId}/edit`,
            {
                question_json: questionJson,
                htmlsrc,
            }
        );
        if (data.detail && data.detail.status === "Success") {
            window.location.assign("/admin/editor/manage_exercises");
            return;
        }
        const message = (data.detail && data.detail.message) || "Unknown error";
        showAlert(message, "error");
    } catch (error) {
        showAlert(`Request failed: ${error.message}`, "error");
    }
}

const QUESTION_ACTIONS = {
    delete: deleteQuestion,
    retire: retireQuestion,
    "clear-flag": clearFlag,
};

function handleQuestionAction(event) {
    // Only the card's own buttons count. The question's HTML is rendered in the
    // card too, and may contain buttons of its own.
    const button = event.target.closest(".question-actions button[data-action]");
    const card = button && button.closest(".flagged-question");
    const action = button && QUESTION_ACTIONS[button.dataset.action];

    if (card && action) {
        action(button.dataset.questionName, button.dataset.baseCourse, card.id);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const questionList = document.getElementById("questions");

    if (questionList) {
        questionList.addEventListener("click", handleQuestionAction);
    }

    const editForm = document.getElementById("editorial-edit-form");

    if (editForm) {
        editForm.addEventListener("submit", saveQuestionEdit);
    }
});
