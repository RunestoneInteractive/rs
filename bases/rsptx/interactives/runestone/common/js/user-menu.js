// ---------------------------------------------------------------------------
// The user ("bust") menu in the PreTeXt navbar
//
// Course name
// ------
// Course Home
// Assignments
// Peer Instruction (Student) (only if the course has a peer assignment)
// Progress
// ------
// Instructor Dashboard
// Peer Instruction (Instructor)
// Author Dashboard (optional)
// Editor Dashboard (optional)
// Request Invoice
// ------
// Change Course
// Profile
// Log Out
// ------
// Problem Report
//
// The book supplies an item template, a separator template and the area to
// fill; we assume only that the item template contains an <a>.
// ---------------------------------------------------------------------------
import { rsPersistConsoleLog } from "./console-capture.js";

function makeLink(itemTemplate, url, title, icon = null, ariaLabel = null) {
    // All we should assume about the item template is that it has an anchor element
    const link = itemTemplate.content.cloneNode(true);
    const linkAnchor = link.querySelector("a");
    if (url) {
        linkAnchor.href = url;
    }
    linkAnchor.innerText = "";
    const contentSpan = document.createElement("span");
    contentSpan.style.display = "inline-flex";
    contentSpan.style.alignItems = "center";
    contentSpan.style.gap = "0.35rem";
    const iconElement = document.createElement("span");
    iconElement.setAttribute("aria-hidden", "true");
    iconElement.className = "material-symbols-outlined";
    iconElement.style.display = "inline-flex";
    iconElement.style.alignItems = "center";
    iconElement.style.justifyContent = "center";
    iconElement.style.width = "1.25em";
    iconElement.style.minWidth = "1.25em";
    if (icon) {
        iconElement.innerText = icon;
    } else {
        iconElement.style.visibility = "hidden";
        iconElement.innerText = "home";
    }
    contentSpan.appendChild(iconElement);
    let linkTitle = document.createElement("span");
    linkTitle.innerText = title;
    contentSpan.appendChild(linkTitle);
    linkAnchor.appendChild(contentSpan);
    if (ariaLabel) {
        linkAnchor.ariaLabel = ariaLabel;
    }
    if (!url) {
        const info = document.createElement("span");
        info.className = linkAnchor.className;
        if (title.length > 30) {
            info.innerText = title.slice(0, 12) + "..." + title.slice(-15);
            // add hover to show full title
            info.title = title;
            info.style.cursor = "help";
        } else {
            info.innerText = title;
        }
        info.style.display = "flex";
        info.style.justifyContent = "center";
        info.style.alignItems = "center";
        linkAnchor.replaceWith(info);
    }
    // return entire item template, not just link
    return link;
}

export function buildUserMenu() {
    const oldDropDown = document.querySelector(
        ".dropdown-content[data-deprecated]",
    );
    if (oldDropDown) oldDropDown.remove();

    const itemTemplate = document.getElementById(
        "ptx-user-dropdown-content_item-template",
    );
    const sepTemplate = document.getElementById(
        "ptx-user-dropdown-content_separator-template",
    );
    const menuContentArea = document.getElementById(
        "ptx-user-dropdown_rs-content",
    );

    if (!itemTemplate || !sepTemplate || !menuContentArea) {
        console.warn("Missing template or content area for user dropdown");
        return;
    }

    const addLink = (...args) =>
        menuContentArea.appendChild(makeLink(itemTemplate, ...args));
    const addSeparator = () =>
        menuContentArea.appendChild(sepTemplate.content.cloneNode(true));

    // A link-less item shows the course name, shortened if it is long.
    addLink(null, eBookConfig.course);
    addSeparator();

    addLink("/ns/course/index", "Course Home", "home");
    addLink("/assignment/student/chooseAssignment", "Assignments", "edit");
    // Only courses with a peer assignment get this link. A server too old to
    // send hasPeerAssignments leaves it undefined, so the link stays.
    if (eBookConfig.hasPeerAssignments !== false) {
        addLink(
            "/assignment/peer/student",
            "Peer Instruction (Student)",
            "groups_3",
        );
    }
    addLink("/assignment/student/studentreport", "Progress");

    if (eBookConfig.isInstructor) {
        addSeparator();
        addLink("/admin/instructor/menu", "Instructor Dashboard", "settings");
        addLink(
            "/assignment/peer/instructor",
            "Peer Instruction (Instructor)",
            "groups_3",
        );
        // On runestone.academy the author server is its own host, so this has to
        // be absolute. Single-proxy deployments set authorServerUrl to /author.
        if (eBookConfig.isAuthor) {
            const authorUrl =
                (eBookConfig.authorServerUrl ||
                    "https://author.runestone.academy/author") + "/";
            addLink(authorUrl, "Author Dashboard");
        }
        if (eBookConfig.isEditor) {
            const editorUrl =
                eBookConfig.editorServerUrl || "/admin/editor/manage_exercises";
            addLink(editorUrl, "Editor Dashboard");
        }
        addLink("/assignment/instructor/invoice_request", "Request Invoice");
    }

    addSeparator();
    addLink("/admin/auth/my_courses", "Change Course", "newsstand");
    addLink("/admin/auth/profile", "Profile");
    addLink("/admin/auth/logout", "Log Out");
    addSeparator();

    const problemReportLink = makeLink(
        itemTemplate,
        "/admin/problem/report",
        "Problem Report",
        "bug_report",
    );
    // The log is already persisted continuously; flush now so nothing in the
    // debounce window is lost.
    const problemReportAnchor = problemReportLink.querySelector("a");
    if (problemReportAnchor) {
        problemReportAnchor.addEventListener("click", rsPersistConsoleLog);
    }
    menuContentArea.appendChild(problemReportLink);
}
