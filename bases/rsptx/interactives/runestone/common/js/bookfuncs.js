/**
 *
 * User: bmiller
 * Original: 2011-04-20
 * Date: 2019-06-14
 * Time: 2:01 PM
 * This change marks the beginning of version 4.0 of the runestone components
 * Login/logout is no longer handled through javascript but rather server side.
 * Many of the components depend on the runestone:login event so we will keep that
 * for now to keep the churn fairly minimal.
 */

/*

 Copyright (C) 2011  Brad Miller  bonelake@gmail.com

 This program is free software: you can redistribute it and/or modify
 it under the terms of the GNU General Public License as published by
 the Free Software Foundation, either version 3 of the License, or
 (at your option) any later version.

 This program is distributed in the hope that it will be useful,
 but WITHOUT ANY WARRANTY; without even the implied warranty of
 MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 GNU General Public License for more details.

 You should have received a copy of the GNU General Public License
 along with this program.  If not, see <http://www.gnu.org/licenses/>.

 */

// Page setup for every Runestone page: login state, navbar, the progress bar,
// the reading-assignment banner, donation appeals, and the signal that lets
// components load. The pieces live in their own modules; this one wires them
// to the page's lifecycle events.
//
// ebook-config.js must stay first: it applies the server's eBookConfig values
// when evaluated, before any other module reads eBookConfig. console-capture.js
// comes next so it buffers as much of the page's console output as it can.
import "./ebook-config.js";
import "./console-capture.js";
import {
    courseNotStartedMessage,
    initPageProgress,
    isCourseStarted,
} from "./page-progress.js";
import { addReadingList } from "./assignment-nav.js";
import { maybeAddStudyCluesWidget } from "./studyclues.js";
import { placeAdCopy } from "./donation-ads.js";
import { buildUserMenu } from "./user-menu.js";

function getCookie(name) {
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop().split(";").shift();
}

/** True when the RS_info cookie already records this browser's timezone. */
function timezoneCookieMatches(data) {
    let RS_info = getCookie("RS_info");
    if (!RS_info) {
        return false;
    }
    try {
        let cleaned = RS_info.replace(/\\054/g, ","); // handle octal comma encoding
        let info = JSON.parse(decodeURIComponent(cleaned));
        info = JSON.parse(decodeURIComponent(info));
        if (
            info.timezone === data.timezone &&
            info.tz_offset === data.timezoneoffset
        ) {
            console.log(
                "Timezone cookie matches, not sending timezone to server",
            );
            return true;
        }
    } catch (e) {
        console.error(
            "Error parsing RS_info cookie, sending timezone to server",
        );
    }
    return false;
}

/**
 * Tell the server this browser's timezone, unless the RS_info cookie shows it
 * already knows. The server answers by setting that cookie.
 */
async function syncTimezone() {
    let data = {
        timezoneoffset: new Date().getTimezoneOffset() / 60,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    if (timezoneCookieMatches(data)) {
        return;
    }
    let request = new Request(
        `${eBookConfig.new_server_prefix}/logger/set_tz_offset`,
        {
            method: "POST",
            body: JSON.stringify(data),
            headers: new Headers({
                "Content-type": "application/json; charset=utf-8",
                Accept: "application/json",
            }),
        },
    );
    try {
        let response = await fetch(request);
        if (!response.ok) {
            console.error(`Failed to set timezone! ${response.statusText}`);
        }
        await response.json();
    } catch (e) {
        console.error(`Error setting timezone ${e}`);
    }
}

// PTX generated pages may have stale HTML. Forcibly re-render the content
// of the progress container. Any logic that modifies the progress container
// should be done after this point, or it will be overwritten.
function resetProgressContainer() {
    const scprogresscontainer = document.getElementById("scprogresscontainer");
    if (scprogresscontainer)
        scprogresscontainer.innerHTML = `
            <div id="scprogress-activity-count">
                You have attempted <span id="scprogresstotal"></span> of
                <span id="scprogressposs"></span> activities on this page.
            </div>
            <div id="subchapterprogress" aria-label="Page progress"></div>
        `;
}

function addCourseNotStartedWarning() {
    const ptxContent = document.getElementById("ptx-content");
    if (!ptxContent) {
        return;
    }
    const warningContainer = document.createElement("div");
    warningContainer.className = "ptx-runestone-container";
    const warningDiv = document.createElement("div");
    warningDiv.className = "course-not-started-warning alert alert-danger";
    warningDiv.textContent = courseNotStartedMessage();
    warningContainer.appendChild(warningDiv);
    ptxContent.insertBefore(warningContainer, ptxContent.firstChild);
}

function setupLoggedInPage() {
    if (!eBookConfig.isInstructor) {
        document.getElementById("ip_dropdown_link")?.remove();
        document.getElementById("inst_peer_link")?.remove();
    }
    document.dispatchEvent(new Event("runestone:login"));
    addReadingList();
    if (!isCourseStarted()) {
        addCourseNotStartedWarning();
    }
    maybeAddStudyCluesWidget();
    return `username: ${eBookConfig.username}`;
}

function setupLoggedOutPage() {
    document.dispatchEvent(new Event("runestone:logout"));
    let bw = document.getElementById("browsing_warning");
    if (bw) {
        bw.innerHTML =
            "<p class='navbar_message'>Saving and Logging are Disabled</p>";
    }
    let aw = document.getElementById("ad_warning");
    if (aw) {
        aw.innerHTML =
            "<p class='navbar_message'>🚫 Log-in to Remove <a href='/admin/legal/ads'>Ads!</a> 🚫 &nbsp;</p>";
    }
    return "Not logged in";
}

async function handlePageSetup() {
    if (eBookConfig.useRunestoneServices) {
        await syncTimezone();
    }
    resetProgressContainer();

    console.log(`This page served by ${eBookConfig.served_by}`);
    const mess = eBookConfig.isLoggedIn
        ? setupLoggedInPage()
        : setupLoggedOutPage();
    document.querySelectorAll(".loggedinuser").forEach((el) => {
        el.innerHTML = mess;
    });

    initPageProgress(eBookConfig.activities);
    notifyRunestoneComponents();
}

function setupNavbarLoggedIn() {
    const profileLink = document.getElementById("profilelink");
    if (profileLink) profileLink.style.removeProperty("display");
    const passwordLink = document.getElementById("passwordlink");
    if (passwordLink) passwordLink.style.removeProperty("display");
    const registerLink = document.getElementById("registerlink");
    if (registerLink) registerLink.style.display = "none";
    document.querySelectorAll("li.loginout").forEach((el) => {
        el.innerHTML = '<a href="/admin/auth/logout">Log Out</a>';
    });
}
document.addEventListener("runestone:login", setupNavbarLoggedIn);

function setupNavbarLoggedOut() {
    if (!eBookConfig.useRunestoneServices) {
        return;
    }
    console.log("setup navbar for logged out");
    const registerLink = document.getElementById("registerlink");
    if (registerLink) registerLink.style.removeProperty("display");
    for (const id of [
        "profilelink",
        "passwordlink",
        "ip_dropdown_link",
        "inst_peer_link",
    ]) {
        const el = document.getElementById(id);
        if (el) el.style.display = "none";
    }
    document.querySelectorAll("li.loginout").forEach((el) => {
        el.innerHTML =
            '<a href="' + eBookConfig.app + '/default/user/login">Login</a>';
    });
    document.querySelectorAll(".footer").forEach((el) => {
        el.innerHTML = "user not logged in";
    });
}
document.addEventListener("runestone:logout", setupNavbarLoggedOut);

function notifyRunestoneComponents() {
    // Runestone components wait until login process is over to load components because of storage issues. This triggers the `dynamic import machinery`, which then sends the login complete signal when this and all dynamic imports are finished.
    console.log("triggering runestone:pre-login-complete");
    document.dispatchEvent(new Event("runestone:pre-login-complete"));
}

// initialize stuff
document.addEventListener("DOMContentLoaded", function () {
    if (eBookConfig) {
        handlePageSetup();
        placeAdCopy();
    } else {
        if (typeof eBookConfig === "undefined") {
            console.log(
                "eBookConfig is not defined.  This page must not be set up for Runestone",
            );
        }
    }
});

// The user menu is registered on window, so it is built after the page setup
// listener above (on document) has run.
window.addEventListener("DOMContentLoaded", buildUserMenu);

// The `mode=browsing` query string has to survive navigation between book
// pages. It must go before any #anchor: the server ignores everything after
// the #, like a comment.
function propagateBrowsingMode() {
    if (!location.href.includes("mode=browsing")) {
        return;
    }
    let queryString = "?mode=browsing";
    document.querySelectorAll("a").forEach((link) => {
        let anchorText = "";
        if (
            link.href.includes("books/published") &&
            !link.href.includes("?mode=browsing")
        ) {
            if (link.href.includes("#")) {
                let aPoint = link.href.indexOf("#");
                anchorText = link.href.substring(aPoint);
                link.href = link.href.substring(0, aPoint);
            }
            link.href = link.href.includes("?")
                ? link.href + queryString.replace("?", "&") + anchorText
                : link.href + queryString + anchorText;
        }
    });
}

window.addEventListener("load", function () {
    // add the video play button overlay image
    document.querySelectorAll(".video-play-overlay").forEach(function (el) {
        el.style.backgroundImage =
            "url('{{pathto('_static/play_overlay_icon.png', 1)}}')";
    });

    // This function is needed to allow the dropdown search bar to work;
    // The default behaviour is that the dropdown menu closes when something in
    // it (like the search bar) is clicked
    document
        .querySelectorAll(".dropdown input, .dropdown label")
        .forEach(function (el) {
            el.addEventListener("click", function (e) {
                e.stopPropagation();
            });
        });

    propagateBrowsingMode();
});
