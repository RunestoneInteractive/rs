// ---------------------------------------------------------------------------
// StudyClues chat widget
//
// A floating chat button for courses with the ``studyClues`` course attribute.
// Queries go to the assignment server, which relays them to StudyClues; the
// markdown answer is rendered with ``marked`` and its reference keys are
// replaced with the content URLs StudyClues sends back.
// ---------------------------------------------------------------------------
import RunestoneBase from "./runestonebase.js";
import { marked } from "marked";

const STUDYCLUES_CSS = `
        #studyclues-fab {
            position: fixed;
            right: 24px;
            bottom: 24px;
            z-index: 9999;
            border: none;
            border-radius: 9999px;
            padding: 12px 18px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            color: #fff;
            background: #2563eb;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
        }

        #studyclues-chat {
            position: fixed;
            right: 24px;
            bottom: 78px;
            z-index: 9999;
            width: min(420px, calc(100vw - 32px));
            height: min(520px, calc(100vh - 120px));
            background: #fff;
            border: 1px solid #d1d5db;
            border-radius: 12px;
            box-shadow: 0 14px 36px rgba(0, 0, 0, 0.25);
            display: none;
            flex-direction: column;
            overflow: hidden;
        }

        #studyclues-chat.open {
            display: flex;
        }

        .studyclues-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 10px 12px;
            border-bottom: 1px solid #e5e7eb;
            font-weight: 600;
            background: #f9fafb;
        }

        .studyclues-close {
            border: none;
            background: transparent;
            cursor: pointer;
            font-size: 16px;
            line-height: 1;
        }

        .studyclues-coach-toggle {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 12px;
            font-weight: 500;
            color: #4b5563;
        }

        .studyclues-coach-toggle input[type="checkbox"] {
            appearance: none;
            -webkit-appearance: none;
            width: 32px;
            height: 18px;
            border-radius: 9999px;
            background: #d1d5db;
            cursor: pointer;
            position: relative;
            transition: background 0.2s;
            flex-shrink: 0;
        }

        .studyclues-coach-toggle input[type="checkbox"]::after {
            content: "";
            position: absolute;
            top: 2px;
            left: 2px;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #fff;
            transition: transform 0.2s;
        }

        .studyclues-coach-toggle input[type="checkbox"]:checked {
            background: #2563eb;
        }

        .studyclues-coach-toggle input[type="checkbox"]:checked::after {
            transform: translateX(14px);
        }

        .studyclues-messages {
            flex: 1;
            overflow-y: auto;
            padding: 12px;
            display: flex;
            flex-direction: column;
            gap: 10px;
            background: var(--background);
            color: var(--bodyFont);
        }

        .studyclues-message {
            max-width: 85%;
            padding: 10px 12px;
            border-radius: 10px;
            white-space: pre-wrap;
            word-break: break-word;
            font-size: 14px;
            line-height: 1.4;
        }

        .studyclues-message.user {
            margin-left: auto;
            background: var(--componentBgColor);
            border: 1px solid #bfdbfe;
            color: var(--bodyFont);
        }

        .studyclues-message.assistant {
            margin-right: auto;
            background: var(--background);
            border: 1px solid var(--grayToWhite);
            color: var(--bodyFont);
        }

        .studyclues-message.studyclues-loading {
            color: var(--bodyFont);
            font-style: italic;
        }

        .studyclues-spinner {
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }

        .studyclues-spinner-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #6b7280;
            opacity: 0.35;
            animation: studyclues-dot-pulse 1s infinite ease-in-out;
        }

        .studyclues-spinner-dot:nth-child(2) {
            animation-delay: 0.15s;
        }

        .studyclues-spinner-dot:nth-child(3) {
            animation-delay: 0.3s;
        }

        @keyframes studyclues-dot-pulse {
            0%,
            80%,
            100% {
                opacity: 0.35;
                transform: scale(1);
            }
            40% {
                opacity: 1;
                transform: scale(1.2);
            }
        }

        .studyclues-inputbar {
            display: flex;
            gap: 8px;
            padding: 10px;
            border-top: 1px solid #e5e7eb;
            background: #fff;
        }

        .studyclues-inputbar input {
            flex: 1;
            min-width: 0;
            border: 1px solid #d1d5db;
            border-radius: 8px;
            padding: 8px 10px;
            font-size: 14px;
        }

        .studyclues-inputbar button {
            border: none;
            border-radius: 8px;
            padding: 8px 12px;
            cursor: pointer;
            color: #fff;
            background: #2563eb;
            font-weight: 600;
        }
`;

const STUDYCLUES_CHAT_HTML = `
        <div class="studyclues-header">
            <span>StudyClues</span>
            <label class="studyclues-coach-toggle">
                <input type="checkbox" id="studyclues-coach-mode" checked />
                Coach Mode
            </label>
            <button class="studyclues-close" aria-label="Close chat">✕</button>
        </div>
        <div class="studyclues-messages"></div>
        <div class="studyclues-inputbar">
            <input type="text" placeholder="Ask a question about this course..." />
            <button type="button">Send</button>
        </div>
`;

const LOADING_HTML =
    'Thinking <span class="studyclues-spinner"><span class="studyclues-spinner-dot"></span><span class="studyclues-spinner-dot"></span><span class="studyclues-spinner-dot"></span></span>';

// -1 until StudyClues assigns a conversation; the first query of a
// conversation is prefixed with the section the reader is on.
let studyCluesConversationId = -1;

// Only used to log queries and responses. Created on first use so pages
// without the widget don't get a stray entry in window.allComponents.
let logger = null;
function logStudyCluesEvent(eventInfo) {
    if (!logger) logger = new RunestoneBase();
    logger.logBookEvent(eventInfo);
}

function appendStudyCluesMessage(messagesEl, role, text, isHtml = false) {
    const bubble = document.createElement("div");
    bubble.className = `studyclues-message ${role}`;
    if (isHtml) {
        bubble.innerHTML = text;
    } else {
        bubble.textContent = text;
    }
    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

/** "<number> <title>" of the section on this page, or "" if there is none. */
function currentSectionInfo() {
    if (
        document.querySelector("body.pretext") &&
        document.querySelector("section.section")
    ) {
        let section = document.querySelector("section.section");
        let sectionTitle = section.querySelector("span.title").innerText;
        let sectionNumber = section.querySelector("span.codenumber").innerText;
        return `${sectionNumber} ${sectionTitle}`;
    }
    let sectionSpan = document.querySelector("span.section-number");
    if (sectionSpan) {
        return sectionSpan.parentElement.innerText.trim();
    }
    return "";
}

/**
 * Turn StudyClues' markdown into HTML, pointing ``[text](key)`` links at the
 * reference URLs it sent and opening every link in a new tab.
 */
function renderStudyCluesResponse(markdownResponse) {
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = marked.parse(markdownResponse);
    tempDiv.querySelectorAll("a").forEach((a) => {
        a.setAttribute("target", "_blank");
    });
    return tempDiv.innerHTML;
}

async function fetchStudyCluesAnswer(query, coachMode) {
    const response = await fetch(`/assignment/student/studyclues_query`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
        },
        body: JSON.stringify({
            query,
            conversation_id: studyCluesConversationId,
            coachMode,
        }),
    });
    if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
    }
    const payload = await response.json();
    const detail = payload?.detail || {};
    const studycluesResponse = detail?.response || {};
    const llmResponse = studycluesResponse?.llm_response;
    const references = studycluesResponse?.references || {};

    if (typeof detail.conversation_id === "number") {
        studyCluesConversationId = detail.conversation_id;
    }

    return (llmResponse || "No response available from StudyClues.").replace(
        /\[([^\]]+)\]\(([^)]+)\)/g,
        (match, text, key) => {
            const url = references[key]?.content_url;
            return url ? `[${text}](${url})` : match;
        },
    );
}

function createStudyCluesWidget() {
    if (document.getElementById("studyclues-fab")) {
        return;
    }

    const style = document.createElement("style");
    style.textContent = STUDYCLUES_CSS;
    document.head.appendChild(style);

    const button = document.createElement("button");
    button.id = "studyclues-fab";
    button.textContent = "StudyClues Chat";

    const chat = document.createElement("div");
    chat.id = "studyclues-chat";
    chat.innerHTML = STUDYCLUES_CHAT_HTML;

    document.body.appendChild(button);
    document.body.appendChild(chat);

    const closeBtn = chat.querySelector(".studyclues-close");
    const messagesEl = chat.querySelector(".studyclues-messages");
    const inputEl = chat.querySelector(".studyclues-inputbar input");
    const sendBtn = chat.querySelector(".studyclues-inputbar button");
    const coachToggle = chat.querySelector("#studyclues-coach-mode");

    let coachMode = coachToggle.checked;
    coachToggle.addEventListener("change", () => {
        coachMode = coachToggle.checked;
    });

    const toggleChat = () => {
        chat.classList.toggle("open");
        if (chat.classList.contains("open")) {
            inputEl.focus();
        }
    };

    const sendMessage = async () => {
        let query = inputEl.value.trim();
        if (!query) {
            return;
        }
        const sectionInfo = currentSectionInfo();
        if (studyCluesConversationId === -1 && sectionInfo) {
            query = `Regarding section "${sectionInfo}": ${query}`;
        }
        logStudyCluesEvent({
            event: "studyclues_query",
            act: `query: ${query}`,
            div_id: `${sectionInfo}`,
        });
        appendStudyCluesMessage(messagesEl, "user", query); // todo: make this conditional on being a book page and on the book being one of the supported books
        inputEl.value = "";
        sendBtn.disabled = true;

        const loadingBubble = document.createElement("div");
        loadingBubble.className =
            "studyclues-message assistant studyclues-loading";
        loadingBubble.innerHTML = LOADING_HTML;
        messagesEl.appendChild(loadingBubble);
        messagesEl.scrollTop = messagesEl.scrollHeight;

        try {
            const markdownResponse = await fetchStudyCluesAnswer(
                query,
                coachMode,
            );
            appendStudyCluesMessage(
                messagesEl,
                "assistant",
                renderStudyCluesResponse(markdownResponse),
                true,
            );
            logStudyCluesEvent({
                event: "studyclues_response",
                act: `coach:${coachMode}:response:${markdownResponse.substring(0, 512)}`,
                div_id: `${sectionInfo}`,
            });
        } catch (err) {
            appendStudyCluesMessage(
                messagesEl,
                "assistant",
                "Sorry, StudyClues is unavailable right now. Please try again.",
            );
            console.error("StudyClues chat error:", err);
        } finally {
            loadingBubble.remove();
            sendBtn.disabled = false;
            inputEl.focus();
        }
    };

    button.addEventListener("click", toggleChat);
    closeBtn.addEventListener("click", toggleChat);
    sendBtn.addEventListener("click", sendMessage);
    inputEl.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter") {
            evt.preventDefault();
            sendMessage();
        }
    });
}

function shouldShowStudyCluesWidget() {
    if (!(
        location.pathname.includes("/ns/books/") ||
        location.pathname.includes("doAssignment")
    )) {
        return false;
    }
    return eBookConfig.course_attrs?.studyClues === "True";
}

/**
 * Add the widget on book and assignment pages of courses that have the
 * ``studyClues`` course attribute set.
 */
export function maybeAddStudyCluesWidget() {
    if (shouldShowStudyCluesWidget()) {
        createStudyCluesWidget();
    }
}
