/*==========================================
=======     Master clickable.js     ========
============================================
===   This file contains the JS for the  ===
===  Runestone clickable area component. ===
============================================
===              Created by              ===
===           Isaiah Mayerchak           ===
===                7/1/15                ===
==========================================*/
"use strict";

import RunestoneBase from "../../common/js/runestonebase.js";
import "../css/clickable.css";
import { highlightCodeUnder } from "../../codehighlight/js/highlight_code_under.js";

export default class ClickableArea extends RunestoneBase {
    constructor(opts) {
        super(opts);
        var orig = opts.orig; // entire <div> element that will be replaced by new HTML
        this.origElem = orig;
        this.divid = orig.id;
        this.useRunestoneServices = opts.useRunestoneServices;
        this.clickableArray = []; // holds all clickable elements
        this.correctArray = []; // holds the IDs of all correct clickable span elements, used for eval
        this.incorrectArray = []; // holds IDs of all incorrect clickable span elements, used for eval
        //For use with Sphinx-rendered html
        this.isTable = false;
        if (this.origElem.getAttribute("data-cc") !== null) {
            if (this.origElem.hasAttribute("data-table")) {
                this.isTable = true;
                this.ccArray = this.origElem.getAttribute("data-cc").split(";");
                this.ciArray = this.origElem.getAttribute("data-ci").split(";");
            } else {
                this.ccArray = this.origElem.getAttribute("data-cc").split(",");
                this.ciArray = this.origElem.getAttribute("data-ci").split(",");
            }
        }
        // For use in the recursive replace function
        this.clickIndex = 0; // Index of this.clickedIndexArray that we're checking against
        this.clickableCounter = 0; // Index of the current clickable element
        this.getQuestion();
        this.getFeedback();
        this.renderNewElements();
        this.caption = "Clickable";
        this.addCaption("runestone");
        this.checkServer("clickableArea", true);
        highlightCodeUnder(this.containerDiv);
    }
    /*===========================
    == Update basic attributes ==
    ===========================*/
    getQuestion() {
        for (var i = 0; i < this.origElem.childNodes.length; i++) {
            const node = this.origElem.childNodes[i];
            if (
                node.nodeType === Node.ELEMENT_NODE &&
                node.hasAttribute("data-question")
            ) {
                this.question = node;
                this.question.classList.add("exercise-statement");
                break;
            }
        }
    }
    getFeedback() {
        this.feedback = "";
        for (var i = 0; i < this.origElem.childNodes.length; i++) {
            const node = this.origElem.childNodes[i];
            if (
                node.nodeType === Node.ELEMENT_NODE &&
                node.hasAttribute("data-feedback")
            ) {
                this.feedback = node;
            }
        }
        if (this.feedback !== "") {
            this.feedback.remove();
            this.feedback = this.feedback.innerHTML;
        }
    }
    /*===========================================
    ====   Functions generating final HTML   ====
    ===========================================*/
    renderNewElements() {
        // wrapper function for generating everything
        this.containerDiv = document.createElement("div");
        this.containerDiv.id = this.origElem.id;
        this.containerDiv.appendChild(this.question);
        const origClass = this.origElem.getAttribute("class");
        if (origClass) {
            this.containerDiv.classList.add(
                ...origClass.split(" ").filter(Boolean),
            );
        }
        this.newDiv = document.createElement("div");
        var newContent = this.origElem.innerHTML;
        while (newContent[0] === "\n") {
            newContent = newContent.slice(1);
        }
        this.newDiv.innerHTML = newContent;
        this.newDiv.classList.add("exercise-content");
        this.containerDiv.appendChild(this.newDiv);
        this.createInstructions();
        this.createButtons();
        this.createFeedbackDiv();
        this.createLiveRegion();
        this.origElem.replaceWith(this.containerDiv);
    }
    createInstructions() {
        // The set of clickables is a group of checkboxes; name it with the
        // question and describe how to work it from the keyboard.
        if (this.question && !this.question.id) {
            this.question.id = `${this.divid}_question`;
        }
        this.instructions = document.createElement("div");
        this.instructions.id = `${this.divid}_instructions`;
        this.instructions.className = "visuallyhidden";
        this.instructions.textContent =
            "Select all that apply. Press Tab to enter or leave the choices. Use the arrow keys to move between choices, Home or End to move to the first or last choice, and press Enter or the space bar to select or unselect a choice.";
        this.containerDiv.appendChild(this.instructions);
        this.newDiv.setAttribute("role", "group");
        if (this.question && this.question.id) {
            this.newDiv.setAttribute("aria-labelledby", this.question.id);
        }
        this.newDiv.setAttribute("aria-describedby", this.instructions.id);
    }
    createButtons() {
        this.submitButton = document.createElement("button"); // Check me button
        this.submitButton.textContent = "Check Me";
        this.submitButton.className = "btn btn-success";
        this.submitButton.name = "do answer";
        this.submitButton.type = "button";
        this.submitButton.onclick = function () {
            this.checkCurrentAnswer();
            this.logCurrentAnswer();
            this.renderFeedback();
        }.bind(this);
        this.containerDiv.appendChild(this.submitButton);
    }
    createFeedbackDiv() {
        this.feedBackDiv = document.createElement("div");
        // Announce the grading result when it is filled in.
        this.feedBackDiv.setAttribute("aria-live", "polite");
        this.containerDiv.appendChild(document.createElement("br"));
        this.containerDiv.appendChild(this.feedBackDiv);
    }
    createLiveRegion() {
        // Off screen region used to announce the running selection count.
        this.liveRegion = document.createElement("div");
        this.liveRegion.className = "visuallyhidden";
        this.liveRegion.setAttribute("aria-live", "polite");
        this.liveRegion.setAttribute("aria-atomic", "true");
        this.containerDiv.appendChild(this.liveRegion);
    }
    announce(message) {
        if (this.liveRegion) {
            this.liveRegion.textContent = message;
        }
    }
    /*===================================
    === Checking/restoring from storage ===
    ===================================*/
    restoreAnswers(data) {
        // Restore answers from storage retrieval done in RunestoneBase or from local storage
        if (data.answer !== undefined) {
            // if we got data from the server
            this.hasStoredAnswers = true;
            this.clickedIndexArray = data.answer.split(";");
        }
        if (this.ccArray === undefined) {
            this.modifyClickables(this.newDiv.childNodes);
        } else {
            // For use with Sphinx-rendered HTML
            this.ccCounter = 0;
            this.ccIndex = 0;
            this.ciIndex = 0;
            if (!this.isTable) {
                this.modifyViaCC(this.newDiv.children);
            } else {
                this.modifyTableViaCC(this.newDiv.children);
            }
        }
    }
    checkLocalStorage() {
        if (this.graderactive) {
            return;
        }
        var storageObj;
        // Gets previous answer data from local storage if it exists
        this.hasStoredAnswers = false;
        var len = localStorage.length;
        if (len > 0) {
            var ex = localStorage.getItem(this.localStorageKey());
            if (ex !== null) {
                this.hasStoredAnswers = true;
                let error = false;
                try {
                    storageObj = JSON.parse(ex);
                } catch (err) {
                    // error while parsing; likely due to bad value stored in storage
                    console.log(
                        `Error parsing stored ClickableArea data for ${this.divid}: ${err.message}`,
                    );
                    error = true;
                }
                if (error || storageObj.timestamp < eBookConfig.termStartDate) {
                    localStorage.removeItem(this.localStorageKey());
                    this.hasStoredAnswers = false;
                    this.restoreAnswers({});
                    return;
                }
                this.clickedIndexArray = storageObj.answer.split(";");
                if (this.useRunestoneServices) {
                    // log answer to server
                    this.givenIndexArray = [];
                    for (var i = 0; i < this.clickableArray.length; i++) {
                        if (
                            this.clickableArray[i].classList.contains(
                                "clickable-clicked",
                            )
                        ) {
                            this.givenIndexArray.push(i);
                        }
                    }
                    this.logBookEvent({
                        event: "clickableArea",
                        act: this.clickedIndexArray.join(";"),
                        answer: this.clickedIndexArray.join(";"),
                        div_id: this.divid,
                        correct: storageObj.correct,
                    });
                }
            }
        }
        this.restoreAnswers({}); // pass empty object
    }
    setLocalStorage(data) {
        // Array of the indices of clicked elements is passed to local storage
        var answer;
        if (data.answer !== undefined) {
            // If we got data from the server, we can just use that
            answer = this.clickedIndexArray.join(";");
        } else {
            this.givenIndexArray = [];
            for (var i = 0; i < this.clickableArray.length; i++) {
                if (
                    this.clickableArray[i].classList.contains(
                        "clickable-clicked",
                    )
                ) {
                    this.givenIndexArray.push(i);
                }
            }
            answer = this.givenIndexArray.join(";");
        }
        var timeStamp = new Date();
        var correct = data.correct;
        var storageObject = {
            answer: answer,
            correct: correct,
            timestamp: timeStamp,
        };
        localStorage.setItem(
            this.localStorageKey(),
            JSON.stringify(storageObject),
        );
    }
    /*==========================
    === Auxilliary functions ===
    ==========================*/
    modifyClickables(childNodes) {
        // Strips the data-correct/data-incorrect labels and updates the correct/incorrect arrays
        for (var i = 0; i < childNodes.length; i++) {
            const node = childNodes[i];
            if (
                node.nodeType === Node.ELEMENT_NODE &&
                (node.hasAttribute("data-correct") ||
                    node.hasAttribute("data-incorrect"))
            ) {
                this.manageNewClickable(node);
                if (node.hasAttribute("data-correct")) {
                    node.removeAttribute("data-correct");
                    this.correctArray.push(node);
                } else {
                    node.removeAttribute("data-incorrect");
                    this.incorrectArray.push(node);
                }
            }
            if (node.childNodes && node.childNodes.length !== 0) {
                this.modifyClickables(node.childNodes);
            }
        }
    }
    modifyViaCC(children) {
        for (var i = 0; i < children.length; i++) {
            if (children[i].children.length !== 0) {
                this.modifyViaCC(children[i].children);
            } else {
                this.ccCounter++;
                if (this.ccCounter === Math.floor(this.ccArray[this.ccIndex])) {
                    this.manageNewClickable(children[i]);
                    this.correctArray.push(children[i]);
                    this.ccIndex++;
                } else if (
                    this.ccCounter === Math.floor(this.ciArray[this.ciIndex])
                ) {
                    this.manageNewClickable(children[i]);
                    this.incorrectArray.push(children[i]);
                    this.ciIndex++;
                }
            }
        }
    }
    modifyTableViaCC(children) {
        // table version of modifyViaCC
        var tComponentArr = [];
        for (let i = 0; i < children.length; i++) {
            if (children[i].nodeName === "TABLE") {
                let tmp = children[i];
                for (let j = 0; j < tmp.children.length; j++) {
                    if (tmp.children[j].nodeName === "THEAD") {
                        tComponentArr.push(tmp.children[j]);
                    } else if (tmp.children[j].nodeName === "TBODY") {
                        tComponentArr.push(tmp.children[j]);
                    } else if (tmp.children[j].nodeName === "TFOOT") {
                        tComponentArr.push(tmp.children[j]);
                    }
                }
            }
        }
        for (var t = 0; t < tComponentArr.length; t++) {
            for (let i = 0; i < tComponentArr[t].children.length; i++) {
                this.ccCounter++;
                // First check if the entire row needs to be clickable
                if (
                    this.ccIndex < this.ccArray.length &&
                    this.ccCounter ===
                        Math.floor(this.ccArray[this.ccIndex].split(",")[0]) &&
                    Math.floor(this.ccArray[this.ccIndex].split(",")[1]) === 0
                ) {
                    this.manageNewClickable(tComponentArr[t].children[i]);
                    this.correctArray.push(tComponentArr[t].children[i]);
                    this.ccIndex++;
                } else if (
                    this.ciIndex < this.ciArray.length &&
                    this.ccCounter ===
                        Math.floor(this.ciArray[this.ciIndex].split(",")[0]) &&
                    Math.floor(this.ciArray[this.ciIndex].split(",")[1]) === 0
                ) {
                    this.manageNewClickable(tComponentArr[t].children[i]);
                    this.incorrectArray.push(tComponentArr[t].children[i]);
                    this.ciIndex++;
                } else {
                    // If not, check the individual data cells
                    for (
                        let j = 0;
                        j < tComponentArr[t].children[i].children.length;
                        j++
                    ) {
                        let tmp = j + 1;
                        if (
                            this.ccIndex < this.ccArray.length &&
                            tmp ===
                                Math.floor(
                                    this.ccArray[this.ccIndex].split(",")[1],
                                ) &&
                            this.ccCounter ===
                                Math.floor(
                                    this.ccArray[this.ccIndex].split(",")[0],
                                )
                        ) {
                            this.manageNewClickable(
                                tComponentArr[t].children[i].children[j],
                            );
                            this.correctArray.push(
                                tComponentArr[t].children[i].children[j],
                            );
                            this.ccIndex++;
                        } else if (
                            this.ciIndex < this.ciArray.length &&
                            tmp ===
                                Math.floor(
                                    this.ciArray[this.ciIndex].split(",")[1],
                                ) &&
                            this.ccCounter ===
                                Math.floor(
                                    this.ciArray[this.ciIndex].split(",")[0],
                                )
                        ) {
                            this.manageNewClickable(
                                tComponentArr[t].children[i].children[j],
                            );
                            this.incorrectArray.push(
                                tComponentArr[t].children[i].children[j],
                            );
                            this.ciIndex++;
                        }
                    }
                }
            }
        }
    }
    manageNewClickable(clickable) {
        // adds the "clickable" functionality
        clickable.classList.add("clickable");
        if (this.hasStoredAnswers) {
            // Check if the element we're about to append to the pre was in local storage as clicked via its index
            if (
                this.clickedIndexArray[this.clickIndex].toString() ===
                this.clickableCounter.toString()
            ) {
                clickable.classList.add("clickable-clicked");
                this.clickIndex++;
                if (this.clickIndex === this.clickedIndexArray.length) {
                    // Stop doing this if the index array is used up
                    this.hasStoredAnswers = false;
                }
            }
        }
        // Expose each clickable as a checkbox so that a screen reader announces
        // its selected state. Only one checkbox is in the page tab order; arrow
        // keys move that tab stop through the group.
        clickable.setAttribute("role", "checkbox");
        clickable.setAttribute(
            "tabindex",
            this.clickableArray.length === 0 ? "0" : "-1",
        );
        clickable.setAttribute(
            "aria-checked",
            clickable.classList.contains("clickable-clicked")
                ? "true"
                : "false",
        );
        clickable.onclick = () => {
            this.focusClickable(clickable);
            this.toggleClickable(clickable);
        };
        clickable.addEventListener("focus", () => {
            this.setActiveClickable(clickable);
        });
        clickable.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" || ev.key === " " || ev.key === "Spacebar") {
                ev.preventDefault(); // keep the space bar from scrolling the page
                this.toggleClickable(clickable);
            } else if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
                ev.preventDefault();
                this.moveClickableFocus(clickable, 1);
            } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
                ev.preventDefault();
                this.moveClickableFocus(clickable, -1);
            } else if (ev.key === "Home") {
                ev.preventDefault();
                this.focusClickable(this.clickableArray[0]);
            } else if (ev.key === "End") {
                ev.preventDefault();
                this.focusClickable(
                    this.clickableArray[this.clickableArray.length - 1],
                );
            }
        });
        this.clickableArray.push(clickable);
        this.clickableCounter++;
    }
    setActiveClickable(clickable) {
        if (
            this.interactionDisabled ||
            !this.clickableArray.includes(clickable)
        ) {
            return;
        }
        for (const choice of this.clickableArray) {
            choice.setAttribute("tabindex", choice === clickable ? "0" : "-1");
        }
    }
    focusClickable(clickable) {
        if (this.interactionDisabled || !clickable) {
            return;
        }
        this.setActiveClickable(clickable);
        clickable.focus();
    }
    moveClickableFocus(clickable, offset) {
        const currentIndex = this.clickableArray.indexOf(clickable);
        if (currentIndex === -1) {
            return;
        }
        const nextIndex = Math.min(
            this.clickableArray.length - 1,
            Math.max(0, currentIndex + offset),
        );
        this.focusClickable(this.clickableArray[nextIndex]);
    }
    toggleClickable(clickable) {
        if (this.interactionDisabled) {
            return;
        }
        this.isAnswered = true;
        const nowSelected = !clickable.classList.contains("clickable-clicked");
        clickable.classList.toggle("clickable-clicked", nowSelected);
        clickable.setAttribute("aria-checked", nowSelected ? "true" : "false");
        if (!nowSelected) {
            // Clear any grading marks left over from a previous Check Me
            clickable.classList.remove("clickable-incorrect");
            clickable.removeAttribute("aria-invalid");
        }
        this.announceSelectionCount();
    }
    announceSelectionCount() {
        const selected = this.clickableArray.filter((el) =>
            el.classList.contains("clickable-clicked"),
        ).length;
        this.announce(
            `${selected} of ${this.clickableArray.length} choices selected.`,
        );
    }
    /*======================================
    == Evaluation and displaying feedback ==
    ======================================*/
    checkCurrentAnswer() {
        // Evaluation is done by iterating over the correct/incorrect arrays and checking by class
        this.correct = true;
        this.correctNum = 0;
        this.incorrectNum = 0;
        for (let i = 0; i < this.correctArray.length; i++) {
            if (!this.correctArray[i].classList.contains("clickable-clicked")) {
                this.correct = false;
            } else {
                this.correctNum++;
            }
        }
        for (let i = 0; i < this.incorrectArray.length; i++) {
            if (
                this.incorrectArray[i].classList.contains("clickable-clicked")
            ) {
                this.correct = false;
                this.incorrectNum++;
            } else {
                this.incorrectArray[i].classList.remove("clickable-incorrect");
                this.incorrectArray[i].removeAttribute("aria-invalid");
            }
        }
        this.percent =
            (this.correctNum - this.incorrectNum) / this.correctArray.length;
        this.percent = Math.max(0, this.percent);
        this.setLocalStorage({ correct: this.correct ? "T" : "F" });
    }

    async logCurrentAnswer(sid) {
        const answer = this.givenIndexArray.join(";");
        let data = {
            event: "clickableArea",
            answer: answer,
            act: answer,
            div_id: this.divid,
            correct: this.correct ? "T" : "F",
        };
        if (typeof sid !== "undefined") {
            data.sid = sid;
        }
        await this.logBookEvent(data);
    }

    renderFeedback() {
        if (this.correct) {
            this.feedBackDiv.innerHTML = "You are Correct!";
            this.feedBackDiv.className = "alert alert-info";
        } else {
            for (let i = 0; i < this.incorrectArray.length; i++) {
                if (
                    this.incorrectArray[i].classList.contains(
                        "clickable-clicked",
                    )
                ) {
                    this.incorrectArray[i].classList.add("clickable-incorrect");
                    // so a screen reader flags the choice when the reader
                    // moves back over it
                    this.incorrectArray[i].setAttribute("aria-invalid", "true");
                } else {
                    this.incorrectArray[i].classList.remove(
                        "clickable-incorrect",
                    );
                    this.incorrectArray[i].removeAttribute("aria-invalid");
                }
            }
            this.feedBackDiv.innerHTML =
                "Incorrect. You clicked on " +
                this.correctNum +
                " of the " +
                this.correctArray.length.toString() +
                " correct elements and " +
                this.incorrectNum +
                " of the " +
                this.incorrectArray.length.toString() +
                " incorrect elements. " +
                this.feedback;
            this.feedBackDiv.className = "alert alert-danger";
        }
    }

    disableInteraction() {
        // The keydown handlers stay attached; they check this flag instead.
        this.interactionDisabled = true;
        for (var i = 0; i < this.clickableArray.length; i++) {
            this.clickableArray[i].style.cursor = "initial";
            this.clickableArray[i].onclick = function () {
                return;
            };
            this.clickableArray[i].setAttribute("aria-disabled", "true");
            this.clickableArray[i].setAttribute("tabindex", "-1");
        }
    }
}

/*=================================
== Find the custom HTML tags and ==
==   execute our code on them    ==
=================================*/
document.addEventListener("runestone:login-complete", function () {
    document
        .querySelectorAll("[data-component=clickablearea]")
        .forEach(function (el, index) {
            if (!el.closest("[data-component=timedAssessment]")) {
                // If this element exists within a timed component, don't render it here
                try {
                    window.componentMap[el.id] = new ClickableArea({
                        orig: el,
                        useRunestoneServices: eBookConfig.useRunestoneServices,
                    });
                } catch (err) {
                    console.log(`Error rendering ClickableArea Problem ${el.id}
                             Details: ${err}`);
                }
            }
        });
});
