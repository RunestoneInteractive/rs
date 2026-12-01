// Configuration for the PI steps and helper functions to handle step progression in the instructor's interface
const STEP_CONFIG = {
    vote1: {
        next: ['makep', 'facechat', 'makeabgroups'],
        status: 'Vote 1 Stopped'
    },
    makep: {
        next: ['vote2'],
        status: 'Text Chat in Progress…'
    },
    facechat: {
        next: ['vote2'],
        status: 'In-person Chat in Progress…'
    },
    makeabgroups: {
        next: ['vote2'],
        status: 'A/B Experiment in Progress…'
    },
    vote2: {
        next: ['vote3'],
        status: 'Vote 2 in Progress…'
    },
    vote3: {
        next: [],
        status: 'Proceed to Next Question'
    }
};

var currentStep = null;
const CHAT_MODALITIES = ['makep', 'facechat', 'makeabgroups'];
// Set once the A/B split has run for this question, so Vote 2 can check for
// students who voted after it.
var abExperimentRan = false;

function disableButton(btn) {
    if (btn) btn.disabled = true;
}
function enableButton(btn) {
    if (btn) btn.disabled = false;
}
function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}
function batchDisable(ids) {
    ids.forEach(i => {
        const b = document.getElementById(i);
        if (b) b.disabled = true;
    });
}
function batchEnable(ids) {
    ids.forEach(i => {
        const b = document.getElementById(i);
        if (b) b.disabled = false;
    });
}

function markStepComplete(btn) {
    if (!btn) return;
    const step = btn.closest('.pi-step');
    if (!step) return;
    const inner = step.querySelector('.pi-step-number-inner');
    step.classList.remove('active');
    if (inner) {
        inner.textContent = '✓';
        inner.style.backgroundColor = '#1A6A8399';
        inner.style.color = '#FFFFFF';
    }
    const group = btn.closest('.pi-step-group');
    if (group) group.classList.remove('active');
}

function markStepActive(btn) {
    if (!btn) return;
    const step = btn.closest('.pi-step');
    const group = btn.closest('.pi-step-group');
    if (step) step.classList.add('active');
    if (group) group.classList.add('active');
}

function handleButtonClick(event) {
    const id = event.target.id;
    const config = STEP_CONFIG[id];
    currentStep = id;
    if (!config) {
        // If no config, do nothing
        return;
    }

    // 1) Update the session‐status text
    setText('pi-session-status', config.status);

    // 2) Disable the clicked button
    const currentBtn = document.getElementById(id);
    disableButton(currentBtn);

    // 3) If this was a “chat modality” (makep, facechat, makeabgroups), disable all chat buttons
    if (CHAT_MODALITIES.includes(id)) {
        batchDisable(CHAT_MODALITIES);
    }

    // 4) Mark the current step as complete (✓, remove “active” outline)
    markStepComplete(currentBtn);

    // 5) Enable the next step(s) in config.next
    if (currentStep !== 'vote1') {
        batchEnable(STEP_CONFIG[currentStep].next);
    }

    // 6) Highlight (add “active” class) to the very first next step
    if (Array.isArray(config.next) && config.next.length > 0) {
        const nextBtn = document.getElementById(config.next[0]);
        markStepActive(nextBtn);
    }
}

// Function to render incoming and outgoing messages for the text chat
function renderMessage({ from, text, direction }) {
    // Create message element
    const message = document.createElement("li");
    message.classList.add(`${direction}-mess`);

    // Sender container
    const sender = document.createElement("div");
    sender.classList.add("sender");

    // Thumbnail using sender initials
    const senderInitials = document.createElement("div");
    senderInitials.classList.add("sender-initials");
    let initials = from.split(" ").map(n => n.charAt(0)).join("").toUpperCase();
    senderInitials.textContent = initials;

    // Sender name
    const senderName = document.createElement("div");
    senderName.classList.add("sender-name");
    senderName.textContent = direction === "outgoing" ? "You" : from;

    sender.appendChild(senderInitials);
    sender.appendChild(senderName);

    // Message content
    const content = document.createElement("div");
    content.classList.add("content");
    content.textContent = text;

    // Append sender and content to message
    message.appendChild(sender);
    message.appendChild(content);

    return message;
}

var ws = null;
var alertSet = false;
// The interval id of a running countDownAndStop countdown, or null.  Used to
// ignore a second stop message instead of starting a second countdown.
var countdownTimer = null;

// Websocket reconnect state.  The server closes the handshake before accepting
// it when the access_token cookie is missing or its JWT has expired, so such a
// connection never fires onopen.  That is what tells an expired session apart
// from a network drop: retrying an expired session can never succeed, so after
// a few tries we stop and ask the student to log in again.  Retrying it
// forever is what filled the book server log with "rejecting unauthenticated
// websocket" warnings -- an abandoned tab reconnected in a tight loop.
var wsRetryCount = 0;
var wsAuthFailures = 0;
var wsGaveUp = false;
var wsClosingForUnload = false;
const WS_MAX_AUTH_FAILURES = 3;
const WS_MAX_BACKOFF_MS = 30000;
// How long a connection has to survive before it counts as healthy.  Backing
// off is reset only after that, so a connection that opens and immediately
// drops still backs off instead of retrying once a second forever.
const WS_STABLE_MS = 10000;

function wsBackoffDelay() {
    return Math.min(1000 * Math.pow(2, wsRetryCount - 1), WS_MAX_BACKOFF_MS);
}

// Connection notices go in the page rather than through alert(): alert blocks
// the tab it fires in and browsers suppress it outright in a background tab,
// so it could neither be seen nor slow the reconnect loop down.
function setConnectionNotice(kind, buildBody) {
    let notice = document.getElementById("pi-connection-notice");
    if (!notice) {
        notice = document.createElement("div");
        notice.id = "pi-connection-notice";
        notice.setAttribute("role", "alert");
        document.body.prepend(notice);
    }
    notice.className = "pi-connection-notice pi-connection-" + kind;
    notice.textContent = "";
    buildBody(notice);
}

function clearConnectionNotice() {
    const notice = document.getElementById("pi-connection-notice");
    if (notice) notice.remove();
}

function showReconnecting() {
    setConnectionNotice("retrying", function (notice) {
        notice.textContent =
            "Lost the connection to the peer instruction server. Reconnecting\u2026";
    });
}

function showSessionExpired() {
    setConnectionNotice("expired", function (notice) {
        notice.appendChild(document.createTextNode(
            "Your session has expired, so this page is no longer connected to " +
            "the peer instruction server. Log in again to continue. "
        ));
        const link = document.createElement("a");
        link.href = "/admin/auth/login?next=" + encodeURIComponent(
            window.location.pathname + window.location.search
        );
        link.textContent = "Log in";
        notice.appendChild(link);
    });
}

function connect(event) {
    if (wsGaveUp) {
        return;
    }
    // Scoped to this attempt so a stale socket's onclose cannot report on the
    // one that replaced it.
    let everOpened = false;
    let openedAt = 0;
    // Build an absolute URL: browsers older than mid-2024 reject a relative one
    // and throw.  Matching the page's scheme gives wss: on https pages.
    const wsScheme = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${wsScheme}//${location.host}/ns/chat/${user}/ws`);
    messageTrail = {};

    ws.onclose = function (closeEvent) {
        if (wsClosingForUnload) {
            return;
        }
        if (everOpened && Date.now() - openedAt >= WS_STABLE_MS) {
            wsRetryCount = 0; // the connection was healthy; start over at 1s
        }
        wsRetryCount += 1;
        if (everOpened) {
            wsAuthFailures = 0;
            showReconnecting();
        } else {
            // Never opened: the handshake itself was refused, which for this
            // endpoint means the session is no longer authenticated.
            wsAuthFailures += 1;
            if (wsAuthFailures >= WS_MAX_AUTH_FAILURES) {
                wsGaveUp = true;
                console.log("Websocket handshake refused repeatedly; giving up");
                showSessionExpired();
                return;
            }
        }
        const delay = wsBackoffDelay();
        console.log(
            `Websocket closed (code ${closeEvent ? closeEvent.code : "unknown"}); ` +
            `reconnecting in ${delay}ms`
        );
        setTimeout(connect, delay);
    };

    // On connect/reconnect fetch the current session phase and re-apply it so a 
    // student who briefly dropped catches up to whatever the class is doing.
    // _catchup flag tells the handlers to skip side effects that should
    // only happen on a live message (vote counting, page navigation).
    ws.onopen = async function () {
        everOpened = true;
        openedAt = Date.now();
        wsAuthFailures = 0;
        clearConnectionNotice();
        console.log("Websocket connected");
        if (typeof window.PI_ASYNC_MODE !== "undefined") return;
        try {
            let urlParams = new URLSearchParams(window.location.search);
            let assignmentId = urlParams.get('assignment_id');
            let resp = await fetch(`/assignment/peer/api/current_state?assignment_id=${assignmentId}`);
            if (!resp.ok) return;
            let phase = await resp.json();
            if (phase && phase.message) {
                if (typeof currentQuestion !== "undefined" && phase.div_id && phase.div_id !== currentQuestion) {
                    let sameAssignment =
                        phase.assignment_id != null &&
                        String(phase.assignment_id) === String(assignmentId);
                    let lastTry = null;
                    try { lastTry = sessionStorage.getItem("piCatchupTarget"); } catch (e) { }
                    let nextForm = document.getElementById("nextqform");
                    if (sameAssignment && nextForm && lastTry !== phase.div_id) {
                        console.log(`Catch-up: class is on ${phase.div_id}, moving there`);
                        try { sessionStorage.setItem("piCatchupTarget", phase.div_id); } catch (e) { }
                        $(window).off("beforeunload");
                        nextForm.submit();
                        return;
                    }
                    console.log(`Catch-up: ignoring stale phase for ${phase.div_id}`);
                    return;
                }
                try { sessionStorage.removeItem("piCatchupTarget"); } catch (e) { }
                console.log(`Catch-up: re-applying phase ${phase.message}`);
                phase._catchup = true;
                ws.onmessage({ data: JSON.stringify(phase) });
            }
        } catch (e) {
            console.log(`current_state catch-up failed: ${e}`);
        }
    };

    ws.onmessage = function (event) {
        const messages = document.getElementById("messages");
        let mess = JSON.parse(event.data);
        // This is an easy to code solution for broadcasting that could go out to
        // multiple courses.  It would be better to catch that on the server side
        // but that will take a bit more work and research
        if (mess.course_name != eBookConfig.course) {
            console.log(`ignoring message to ${mess.course_name}`);
            return;
        }
        if (mess.type === "text") {
            if (!(mess.time in messageTrail)) {
                let message = renderMessage({
                    from: mess.from,
                    text: mess.message,
                    direction: "incoming"
                });

                // Append message to messages container
                messages.appendChild(message);
                messages.scrollTop = messages.scrollHeight;
                messageTrail[mess.time] = mess.message;
            }
        } else if (mess.type === "control") {
            let messarea;
            switch (mess.message) {
                // This will be some kind of control message for the page
                case "countDownAndStop":
                    console.log("Got countDownAndStop message");
                    messarea = document.getElementById("imessage");
                    if (mess._catchup) {
                        // Voting already ended while we were disconnected: just make
                        // sure it stays closed.  Don't re-run the countdown, since
                        // that would log the student's answer again.
                        voteStopped = true;
                        if (!eBookConfig.isInstructor) {
                            let qq = window.componentMap[currentQuestion];
                            qq.submitButton.disabled = true;
                            qq.disableInteraction();
                            messarea.innerHTML = `<h2>Voting is closed.</h2>`;
                        }
                        break;
                    }
                    if (countdownTimer !== null) {
                        console.log("Ignoring duplicate countDownAndStop; countdown already running");
                        break;
                    }
                    let count = 5;
                    let itimerid = setInterval(async function () {
                        console.log(`count is ${count}`);
                        if (count > 0) {
                            messarea.style.color = "var(--rs-color-danger-hover)";
                            messarea.setAttribute("aria-live", count === 5 ? "polite" : "off");
                            messarea.innerHTML = `<h2>Finish up! Only ${count} seconds remaining.</h2>`;
                            count = count - 1;
                        } else {
                            console.log("Timer expired. Clean up and get ready to chat!");
                            voteStopped = true;
                            countdownTimer = null;
                            clearInterval(itimerid);
                            messarea.style.color = "black";
                            messarea.setAttribute("aria-live", "polite");
                            if (!eBookConfig.isInstructor) {
                                // Record the answer of a student who selected one but
                                // never pressed Submit during this vote.  Students who
                                // did submit were already logged by the button.
                                let qq = window.componentMap[currentQuestion];
                                if (!qq.didSubmit && qq.isAnswered) {
                                    qq.checkCurrentAnswer();
                                    if (qq.givenArray.length > 0) {
                                        qq.logCurrentAnswer();
                                    }
                                }
                            } else {
                                // instructors only
                                if (currentStep === 'vote1') {
                                    batchEnable(STEP_CONFIG['vote1'].next);
                                    enableButton(document.getElementById('makeabgroups'));
                                }
                            }

                            // hide the discussion
                            let discPanel = document.getElementById("discussion_panel");
                            console.log("voteNum is " + getVoteNum());
                            if (discPanel && getVoteNum() > 1) {
                                console.log("Hiding discussion panel");
                                discPanel.style.display = "none";
                            }
                            let currAnswer = window.componentMap[currentQuestion].answer;
                            if (typeof currAnswer === "undefined") {
                                if (!eBookConfig.isInstructor) {
                                    messarea.innerHTML = `<h2>You have not answered the question</h2><p>You will not be able to participate in any discussion unless you answer the question.</p>`;
                                } else {
                                    messarea.innerHTML = ``;
                                }
                            } else {
                                if (getVoteNum() < 2) {
                                    messarea.innerHTML = `<h2>Wait for your instructor to start the discussion.</h2>`;
                                } else {
                                    messarea.innerHTML = `<h2>Voting for this question is complete.</h2>`;
                                    let feedbackDiv = document.getElementById(`${currentQuestion}_feedback`);
                                    feedbackDiv.style.display = "none";
                                }
                            }

                            if (!eBookConfig.isInstructor) {
                                let qq = window.componentMap[currentQuestion];
                                qq.submitButton.disabled = true;
                                qq.disableInteraction();
                            }
                            // Get the current answer and insert it into the
                            let ansSlot = document.getElementById("first_answer");
                            const ordA = 65;
                            if (typeof currAnswer !== "undefined") {
                                currAnswer = answerToString(currAnswer);
                                ansSlot.innerHTML = currAnswer;
                            }
                            // send log message to indicate voting is over
                            if (typeof voteNum !== "undefined" && voteNum == 2) {
                                logPeerEvent({
                                    sid: eBookConfig.username,
                                    div_id: currentQuestion,
                                    event: "peer",
                                    act: "stop_question",
                                    course_name: eBookConfig.course,
                                });
                            }
                        }
                    }, 1000);
                    countdownTimer = itimerid;
                    break;
                case "enableVote":
                    console.log("Got enableVote message");
                    voteStopped = false;
                    // Start the new vote with a clean slate so the end-of-vote
                    // logging only reflects what happened in this vote.
                    window.componentMap[currentQuestion].didSubmit = false;
                    window.componentMap[currentQuestion].isAnswered = false;
                    window.componentMap[currentQuestion].submitButton.disabled = false;
                    window.componentMap[currentQuestion].submitButton.innerHTML =
                        "Submit";
                    window.componentMap[currentQuestion].enableInteraction();
                    if (typeof studentVoteCount !== "undefined" && !mess._catchup) {
                        studentVoteCount += 1;
                        if (studentVoteCount > 2) {
                            studentVoteCount = 2;
                            console.log("WARNING: resetting studentVoteCount to 2");
                        }
                        // set a timer to check if the student hasn't voted in 10 seconds
                        // give them a warning.
                        setTimeout(() => {
                            if (studentVoteCount > 1 && !vote2done && !alertSet) {
                                alert(
                                    "You must vote twice, even if want to keep your answer the same!"
                                );
                                alertSet = true;
                            }
                        }, 10000);
                    }
                    messarea = document.getElementById("imessage");
                    messarea.innerHTML = `<h2>Time to make your 2nd vote!</h2>`;
                    let feedbackDiv = document.getElementById(`${currentQuestion}_feedback`);
                    feedbackDiv.innerHTML = "";
                    feedbackDiv.className = "";
                    $(".runestone [type=radio]").prop("checked", false);
                    $(".runestone [type=checkbox]").prop("checked", false);
                    break;
                case "enableNext":
                    console.log("Got enableNext message");
                    if (mess._catchup) break;
                    // This moves the student to the next question in the assignment
                    // first disable the handler to prevent leaving the page.
                    $(window).off("beforeunload");
                    let nextForm = document.getElementById("nextqform");
                    nextForm.submit();
                    break;
                case "enableChat":
                    console.log(`got enableChat message with ${mess.answer}`);
                    messarea = document.getElementById("imessage");
                    messarea.innerHTML = `<h2>Text Chat Ready</h2><p>Please discuss with your partner(s) in the chat panel to the right.</p>`;
                    let discPanel = document.getElementById("discussion_panel");
                    if (discPanel) {
                        discPanel.style.display = "block";
                    }
                    let peerlist = document.getElementById("peerlist");
                    const ordA = 65;
                    // On catch-up the per-partner payload isn't stored, so keep existing rows
                    if (!mess._catchup) {
                        while (peerlist.children.length > 1) {
                            peerlist.removeChild(peerlist.lastChild);
                        }
                    }
                    adict = mess.answer ? JSON.parse(mess.answer) : {};
                    for (const key in adict) {
                        let currAnswer = adict[key];
                        let newpeer = document.createElement("p");
                        newpeer.innerText = `${key}: `;
                        const strong = document.createElement("strong");
                        strong.innerText = currAnswer;
                        newpeer.appendChild(strong);
                        peerlist.appendChild(newpeer);
                    }
                    break;
                case "enableFaceChat":
                    console.log("got enableFaceChat message");
                    console.log(`group = ${mess.group}`);
                    // The verbal instructions go in the right-hand panel, where
                    // students look during discussion, not the banner at the top.
                    messarea = document.getElementById("imessage");
                    messarea.innerHTML = "";
                    showVerbalMessage(mess.group);

                    let facechat = document.getElementById("group_select_panel");
                    if (facechat) {
                        facechat.style.display = "block";
                        // select2 mis-renders (zero width / invisible) when it was
                        // initialized while the panel was hidden. Re-initialize now
                        // that the panel is visible so the dropdown always appears.
                        if ($('#assignment_group').data('select2')) {
                            $('#assignment_group').select2('destroy');
                        }
                        $('#assignment_group').select2({
                            placeholder: "Click to search or select by name",
                            allowClear: true,
                            maximumSelectionLength: 4,
                        });
                    }
                    break; // incase default
                case "abNoGroup":
                    // The A/B split only includes students whose vote was in when
                    // it ran, so explain why this student has no group.
                    console.log("got abNoGroup message");
                    messarea = document.getElementById("imessage");
                    messarea.innerHTML = `<h2>You were not placed in a discussion group</h2><p>Your instructor made the groups before your answer was recorded, so you were left out of them for this question. This can happen if you answered late or your connection dropped. You can still vote again when your instructor starts Vote 2.</p>`;
                    break;
                default:
                    console.log("unknown control message");
            }
        }
    };

    window.onbeforeunload = function () {
        wsClosingForUnload = true; // suppress the reconnect scheduled by onclose
        ws.onclose = function () { }; // disable onclose handler first
        ws.close();
    };
}

// Fill the verbal discussion message in the right-hand panel. ``group`` is the
// list of partner names the server sends in A/B mode; plain in-person chat
// sends none, so students just get the general instruction.
function showVerbalMessage(group) {
    const box = document.getElementById("verbal-chat-message");
    if (!box) return;
    box.innerHTML = "";
    const heading = document.createElement("h2");
    heading.textContent = "Verbal Discussion";
    box.appendChild(heading);
    const p = document.createElement("p");
    const names = Array.isArray(group) ? group.filter((n) => n) : [];
    if (names.length) {
        p.append("Please talk to ");
        names.forEach((name, i) => {
            if (i > 0) p.append(i === names.length - 1 ? " and " : ", ");
            const strong = document.createElement("strong");
            strong.textContent = name;
            p.appendChild(strong);
        });
        p.append(".");
    } else {
        p.textContent = "Please have a verbal discussion with your group.";
    }
    box.appendChild(p);
}

function getVoteNum() {
    if (typeof voteNum !== "undefined") {
        return voteNum;
    } else if (typeof studentVoteCount !== "undefined") {
        return studentVoteCount;
    } else {
        throw "Both voteNum and studentVoteCount are undefined";
    }
}

function answerToString(currAnswer) {
    const ordA = 65;
    // Single-answer mchoice questions store the choice index as a Number
    // (multi-answer stores a comma-joined String), so normalize first.
    currAnswer = String(currAnswer);
    if (currAnswer.indexOf(",") > -1) {
        let alist = currAnswer.split(",");
        let nlist = [];
        for (let x of alist) {
            nlist.push(String.fromCharCode(ordA + parseInt(x)));
        }
        currAnswer = nlist.join(",");
    } else {
        currAnswer = String.fromCharCode(ordA + parseInt(currAnswer));
    }
    console.log(`returning ${currAnswer}`);
    return currAnswer;
}

async function logPeerEvent(eventInfo) {
    // This can be refactored to take some parameters if peer grows
    // to require more logging functionality.
    console.log(`logging peer event ${eventInfo}`)
    let headers = new Headers({
        "Content-type": "application/json; charset=utf-8",
        Accept: "application/json",
    });
    let request = new Request(`${eBookConfig.new_server_prefix}/logger/bookevent`, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(eventInfo),
    });
    try {
        let response = await fetch(request);
        if (!response.ok) {
            throw new Error("Failed to save the log entry");
        }
        post_return = response.json();
    } catch (e) {
        alert(`Error: Your action was not saved! The error was ${e}`);
        console.log(`Error: ${e}`);
    }
}

async function sendLtiScores(event) {
    // parse the assignment_id from the location.search
    let urlParams = new URLSearchParams(window.location.search);
    let assignmentId = urlParams.get('assignment_id');

    let data = {
        div_id: currentQuestion,
        course_name: eBookConfig.course,
        assignment_id: assignmentId,
    };
    let jsheaders = new Headers({
        "Content-type": "application/json; charset=utf-8",
        Accept: "application/json",
    });
    let request = new Request("/assignment/peer/send_lti_scores", {
        method: "POST",
        headers: jsheaders,
        body: JSON.stringify(data),
    });
    let resp = await fetch(request);
    let spec = await resp.json();
    if (spec !== "success") {
        alert(`Scores not sent! ${spec}`);
    } else {
        // success
        let butt = document.querySelector("#sendScores");
        butt.classList.replace("btn-info", "btn-secondary");
        butt.disabled = true;
    }
}


// Send a message to the websocket server
// the server can then broadcast the message or send it to a
// specific user
async function sendMessage(event) {
    const messages = document.getElementById("messages");
    const input = document.getElementById("messageText");
    const sendButton = document.getElementById("sendpeermsg");
    const messageText = input.value.trim();

    if (messageText === "") {
        input.focus();
        return;
    }

    let mess = {
        type: "text",
        message: messageText,
        time: Date.now(),
        broadcast: false,
        course_name: eBookConfig.course,
        div_id: currentQuestion,
    };

    await publishMessage(mess);

    let message = renderMessage({
        from: user,  
        text: messageText,
        direction: "outgoing"
    });

    // Append message to messages container
    messages.appendChild(message);
    messages.scrollTop = messages.scrollHeight;

    input.value = "";
    input.focus();

    // Disable the send button after sending a message
    sendButton.classList.add("disabled");
}

function warnAndStopVote(event) {
    handleButtonClick(event);

    let mess = {
        type: "control",
        message: "countDownAndStop",
        broadcast: true,
        course_name: eBookConfig.course,
        assignment_id: typeof assignment_id !== "undefined" ? assignment_id : null,
        div_id: currentQuestion,
    };

    publishMessage(mess);
    if (event.srcElement.id == "vote1") {
        let butt = document.querySelector("#vote1");
        butt.classList.replace("btn-info", "btn-secondary");
    } else {
        let butt = document.querySelector("#vote3");
        butt.classList.replace("btn-info", "btn-secondary");
        let sendScore = document.querySelector("#sendScores");
        if (sendScore) {
            sendScore.disabled = false;
        }
        const hideShowGraphButton = document.querySelector("#hideShowGraph");
        hideShowGraphButton.disabled = false;
        if (abExperimentRan) {
            // wait out the 5 second countdown so the last answers are in
            setTimeout(showAbLateVoters, 8000);
        }
    }
    event.srcElement.disabled = true;
}

async function makePartners(event, is_ab) {
    // first make sure there are enough votes to make pairs
    if (answerCount < 2) {
        alert("Not enough votes to make groups");
        return;
    }
    let butt = document.querySelector("#makep");
    butt.classList.replace("btn-info", "btn-secondary");
    let gs = document.getElementById("groupsize").value;
    let urlParams = new URLSearchParams(window.location.search);
    let assignmentId = urlParams.get('assignment_id');
    let data = {
        div_id: currentQuestion,
        start_time: startTime, // set in dashboard.html when loaded
        group_size: gs,
        is_ab: is_ab,
        assignment_id: assignmentId ? parseInt(assignmentId) : null,
    };
    let jsheaders = new Headers({
        "Content-type": "application/json; charset=utf-8",
        Accept: "application/json",
    });
    let request = new Request("/assignment/peer/api/make_pairs", {
        method: "POST",
        headers: jsheaders,
        body: JSON.stringify(data),
    });
    let resp = await fetch(request);
    if (!resp.ok) {
        alert(`Pairs not made ${resp.statusText}`);
    }
    let spec = await resp.json();
    if (spec.status !== "success") {
        alert(`Pairs not made! ${spec}`);
    } else {
        // success
        handleButtonClick(event);
        butt.disabled = true;
        if (is_ab) {
            batchDisable(CHAT_MODALITIES);
            disableButton(document.getElementById('makeabgroups'));
            setText('pi-session-status', 'A/B Experiment in Progress…');
            abExperimentRan = true;
        }
        document.querySelector("#vote2").disabled = false;
    }
}

async function enableFaceChat(event) {
    handleButtonClick(event);

    let mess = {
        type: "control",
        message: "enableFaceChat",
        broadcast: true,
        course_name: eBookConfig.course,
    };
    publishMessage(mess);

    let faceChatButton = document.querySelector("#facechat");
    faceChatButton.classList.replace("btn-info", "btn-secondary");
    faceChatButton.disabled = true;

    let textChatButton = document.querySelector("#makep");
    textChatButton.classList.replace("btn-info", "btn-secondary");
    textChatButton.disabled = true;

    document.querySelector("#vote2").disabled = false;
}

function startVote2(event) {
    handleButtonClick(event);

    let butt = document.querySelector("#vote2");
    butt.classList.replace("btn-info", "btn-secondary");
    event.srcElement.disabled = true;
    voteNum += 1;
    startTime2 = new Date().toUTCString();
    let mess = {
        type: "control",
        message: "enableVote",
        broadcast: true,
        course_name: eBookConfig.course,
        assignment_id: typeof assignment_id !== "undefined" ? assignment_id : null,
        div_id: currentQuestion,
    };
    //ws.send(JSON.stringify(mess));
    publishMessage(mess);

    // Disable chat/experiment buttons once Vote 2 begins
    let textChatButton = document.querySelector("#makep");
    textChatButton.classList.replace("btn-info", "btn-secondary");
    textChatButton.disabled = true;
    let faceChatButton = document.querySelector("#facechat");
    faceChatButton.classList.replace("btn-info", "btn-secondary");
    faceChatButton.disabled = true;
    disableButton(document.getElementById('makeabgroups'));

    // Enabling the "Stop Vote 2" button once Vote 2 begins
    document.querySelector("#vote3").disabled = false;
    let counterel = document.querySelector("#counter2");
    counterel.innerHTML = "<p>Vote 2 Answers: 0</p>";
}

async function showAbLateVoters() {
    const note = document.getElementById("abLateNote");
    if (!note) return;
    try {
        const resp = await fetch("/assignment/peer/api/ab_late_voters", {
            method: "POST",
            headers: { "Content-type": "application/json; charset=utf-8" },
            body: JSON.stringify({ div_id: currentQuestion, start_time: startTime }),
        });
        if (!resp.ok) return;
        const spec = await resp.json();
        const n = (spec.late || []).length;
        if (n === 0) return;
        note.textContent =
            `${n} ${n === 1 ? "student" : "students"} voted after the A/B groups were made, ` +
            "so they aren't in either condition and are left out of the A/B results.";
        note.style.display = "block";
    } catch (e) {
        console.log(`could not check for late A/B voters: ${e}`);
    }
}

async function clearPartners(event) {
    let butt = document.querySelector("#clearp");
    butt.classList.replace("btn-info", "btn-secondary");

    let data = {
        div_id: currentQuestion,
    };
    let jsheaders = new Headers({
        "Content-type": "application/json; charset=utf-8",
        Accept: "application/json",
    });
    let request = new Request("/assignment/peer/clear_pairs", {
        method: "POST",
        headers: jsheaders,
        body: JSON.stringify(data),
    });
    let resp = await fetch(request);
    let spec = await resp.json();
}

function enableNext() {
    let mess = {
        type: "control",
        message: "enableNext",
        broadcast: true,
        course_name: eBookConfig.course,
        assignment_id: typeof assignment_id !== "undefined" ? assignment_id : null,
        div_id: currentQuestion,
    };
    if (typeof voteNum !== "undefined" && voteNum < 2) {
        logPeerEvent({
            sid: eBookConfig.username,
            div_id: currentQuestion,
            event: "peer",
            act: "stop_question",
            course_name: eBookConfig.course,
        });
    }
    publishMessage(mess);
    return true;
}

async function publishMessage(data) {
    let jsheaders = new Headers({
        "Content-type": "application/json; charset=utf-8",
        Accept: "application/json",
    });
    let request = new Request("/assignment/peer/api/publish_message", {
        method: "POST",
        headers: jsheaders,
        body: JSON.stringify(data),
    });
    let resp = await fetch(request);
    let spec = await resp.json();
}


// This function is only for use with the async mode of peer instruction
//
async function showPeerEnableVote2() {
    // Log the justification from this student
    let mess = document.getElementById("messageText").value;

    await logPeerEvent({
        sid: eBookConfig.username,
        div_id: currentQuestion,
        event: "sendmessage",
        act: `to:system:${mess}`,
        course_name: eBookConfig.course,
    });

    // send a request to get a peer response and display it.
    let data = {
        div_id: currentQuestion,
        course: eBookConfig.course,
    };
    let jsheaders = new Headers({
        "Content-type": "application/json; charset=utf-8",
        Accept: "application/json",
    });
    let request = new Request("/assignment/peer/api/get_async_explainer", {
        method: "POST",
        headers: jsheaders,
        body: JSON.stringify(data),
    });
    let resp = await fetch(request);
    if (!resp.ok) {
        alert(`Error getting a justification ${resp.statusText}`);
    }
    let spec = await resp.json();
    let peerMess = spec.mess;
    let peerNameEl = document.getElementById("peerName");
    // iterate over responses
    let res = "";
    for (let response in spec.responses) {
        res += `User ${response} answered ${answerToString(
            spec.responses[response]
        )} <br />`;
    }
    //peerNameEl.innerHTML = `User ${spec.user} answered ${answerToString(spec.answer)}`;
    peerNameEl.innerHTML = res;
    let peerEl = document.getElementById("peerJust");
    peerEl.innerHTML = peerMess;
    let nextStep = document.getElementById("nextStep");
    nextStep.innerHTML =
        "Please answer the question again, even if you do not wish to change your answer. After answering, click the button to go on to the next question.";
    nextStep.style.color = "red";
    let cq = document.getElementById(`${currentQuestion}_feedback`);
    cq.style.display = "none";

    $(".runestone [type=radio]").prop("checked", false);
    $(".runestone [type=checkbox]").prop("checked", false);
    studentVoteCount += 1;
    studentSubmittedVote2 = false;
    let checkme = document.querySelector(".runestone button");
    if (checkme.innerHTML === "Check Me") {
        checkme.addEventListener("click", function (event) {
            studentSubmittedVote2 = true;
            cq.style.display = "block";
        });
    }
}

async function setupPeerGroup() {
    let jsonHeaders = new Headers({
        "Content-type": "application/json; charset=utf-8",
        Accept: "application/json",
    });

    let request = new Request("/assignment/peer/course_students", {
        method: "GET",
        headers: jsonHeaders,
    });

    var studentList = {
        s1: "User 1",
        s2: "User 2",
        s3: "User 3",
        s4: "User 4",
        s5: "User 5",
    }

    try {
        let response = await fetch(request);
        if (!response.ok) {
            console.error(`Failed to get the student list for groups! ${response.statusText}`);
        } else {
            studentList = await response.json();
        }
    } catch (e) {
        console.log(`Error: ${e}`);
    }



    let select = document.getElementById("assignment_group");
    for (let [sid, name] of Object.entries(studentList)) {
        if (sid === eBookConfig.username) continue;
        let opt = document.createElement("option");
        peerList = localStorage.getItem("peerList");
        if (!peerList) {
            peerList = "";
        }
        opt.value = sid;
        opt.innerHTML = `${studentList[sid]} (${sid})`;
        if (peerList.indexOf(sid) > -1) {
            opt.selected = true;
        }
        select.appendChild(opt);
    }
    // Make the select element searchable with multiple selections
    $('.assignment_partner_select').select2({
        placeholder: "Click to search or select by name",
        allowClear: true,
        maximumSelectionLength: 4,
    });

}

$(function () {
    let tinput = document.getElementById("messageText");
    let sendButton = document.getElementById("sendpeermsg");

    if (tinput && sendButton) {
        tinput.addEventListener("input", function () {
            let message = this.value.trim();
            if (message !== "") {
                sendButton.classList.remove("disabled");
            } else {
                sendButton.classList.add("disabled");
            }
        });

        tinput.addEventListener("keydown", function (event) {
            if (event.key === "Enter") {
                event.preventDefault();
                let message = this.value.trim();
                if (message != "") {
                    document.getElementById("sendpeermsg").click();
                }
            }
        });
    }
});
