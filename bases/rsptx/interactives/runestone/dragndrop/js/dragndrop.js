/*==========================================
=======     Master dragndrop.js     ========
============================================
===     This file contains the JS for    ===
=== the Runestone Drag n drop component. ===
============================================
===              Created by              ===
===           Isaiah Mayerchak           ===
===                7/6/15                ===
===              Brad MIller             ===
===                2/7/19                ===
===               12/30/24               ===
==========================================*/

/*
 * Some terminology:
 * - draggable: the element that is being dragged
 * - dropzone: the element that is being dropped on
 * - premise: the element that is being dragged
 * - response: the element that is being dropped on
 * - category: each premis and response have a category.  Several premises can have the same category
 * and be dropped onto the same response.  If a premise has no response its category will not be in
 * the list of categories.
 *
 * Key variables:
 * - dragArray: an array of draggable elements
 * - dropArray: an array of dropzone elements
 * - categories: an array of all categories
 */
"use strict";

import RunestoneBase from "../../common/js/runestonebase.js";
import { t } from "../../common/js/rsi18n.js";
import {
    disableMathJaxTabStops,
    getAccessibleElementText,
} from "../../common/js/mathjax-a11y.js";
import { DragndropXmlConverter } from "./xmlconversion.js";
import "../css/dragndrop.less";
import "./dragndrop-i18n.en.js";
import "./dragndrop-i18n.pt-br.js";
import "./dragndrop-i18n.sr-Cyrl.js";
import { highlightCodeUnder } from "../../codehighlight/js/highlight_code_under.js";
//import "./DragDropTouch.js";

// The student must have at least this many gradeable tries before misplaced
// blocks are colored red.
const MIN_TRIES_FOR_COLOR = 3;

export default class DragNDrop extends RunestoneBase {
    constructor(opts) {
        super(opts);
        var orig = opts.orig; // entire <ul> element that will be replaced by new HTML
        this.origElem = orig;
        this.divid = orig.id;
        this.useRunestoneServices = opts.useRunestoneServices;
        this.random = true;
        //check if the original element has a data-random attribute set to the value "no"
        if (this.origElem.dataset.random === "no") {
            this.random = false;
        }
        this.feedback = "";
        this.question = "";
        this.selectedPremise = null;
        this.activeResponse = null;
        // Number of times the student has submitted a gradeable attempt (one
        // where they have placed enough blocks). Misplaced blocks are only
        // colored red once this reaches MIN_TRIES_FOR_COLOR.
        this.tries = 0;
        this.populate(); // Populates this.responseArray, this.premiseArray, this.feedback and this.question
        this.createNewElements();
        this.caption = "Drag-N-Drop";
        this.addCaption("runestone");
        highlightCodeUnder(this.containerDiv);
    }

    /*======================
    === Update variables ===
    ======================*/
    populate() {
        this.responseArray = [];
        this.premiseArray = [];
        // Feedback an author attached to an individual premise or response,
        // keyed by element id: { label, feedback }.
        this.cardFeedback = {};
        let invisibleErrorDiv = document.createElement("div");
        invisibleErrorDiv.classList.add("ptx-runestone-container");
        document.body.appendChild(invisibleErrorDiv);
        console.log("Populating DragNDrop with premises and responses");
        // A question may be authored as a <script> block -- either XML
        // (type="text/xml") or JSON -- in the same shape used by matching,
        // instead of the legacy data-subcomponent markup.
        const script = this.origElem.querySelector("script");
        if (script) {
            this.populateFromScript(script, invisibleErrorDiv);
        } else {
            this.populateFromHtml(invisibleErrorDiv);
        }
    }

    /*
     * Build the premises/responses from the legacy markup where each
     * draggable/dropzone is a data-subcomponent element linked by data-category.
     */
    populateFromHtml(invisibleErrorDiv) {
        this.cards = this.origElem.querySelectorAll(
            "[data-subcomponent='draggable']",
        );
        for (let element of this.cards) {
            this.makePremise(
                element.id,
                element.innerHTML,
                this.getCategory(element),
                invisibleErrorDiv,
            );
        }
        if (this.random) {
            // Shuffle the premiseArray if random is true
            this.premiseArray = shuffleArray(this.premiseArray);
        }
        for (let element of this.origElem.querySelectorAll(
            "[data-subcomponent='dropzone']",
        )) {
            this.makeResponse(
                element.getAttribute("for").replace("drag", "drop"),
                element.innerHTML,
                this.getCategory(element),
            );
        }

        this.question = this.origElem.querySelector(
            "[data-subcomponent='question']",
        ).innerHTML;
        let feedback = this.origElem.querySelector(
            "[data-subcomponent='feedback']",
        );
        if (feedback) {
            this.feedback = feedback.innerHTML;
        }
    }

    /*
     * Build the premises/responses from a <script> representation of the
     * question. The script holds either XML (type="text/xml", parsed by
     * DragndropXmlConverter) or JSON; both yield the same shape used by
     * matching.js:
     *   { statement, feedback,
     *     left:  [{id, label, feedback?}, ...],   // draggables (premises)
     *     right: [{id, label, feedback?}, ...],   // dropzones (responses)
     *     correctAnswers: [[leftId, rightId], ...] }
     * A premise belongs in the dropzone given by its correctAnswers pair, so we
     * use the response id as the shared category. Several premises may map to
     * the same response (many-to-one). A premise that appears in no pair is a
     * distractor and gets a category that matches no dropzone. A card's
     * optional feedback is shown when that card ends up in the wrong place.
     */
    populateFromScript(script, invisibleErrorDiv) {
        let data;
        try {
            if (script.type == "text/xml") {
                data = new DragndropXmlConverter(script.textContent).toJson();
            } else {
                data = JSON.parse(script.textContent);
            }
        } catch (err) {
            console.error("Failed to parse dragndrop question data:", err);
            return;
        }
        this.boxData = data;
        let premiseCategory = {};
        for (let pair of data.correctAnswers || []) {
            premiseCategory[pair[0]] = pair[1];
        }
        for (let item of data.left || []) {
            let category = premiseCategory[item.id] || "distractor-" + item.id;
            this.makePremise(item.id, item.label, category, invisibleErrorDiv);
            this.addCardFeedback(item);
        }
        if (this.random) {
            // Shuffle the premiseArray if random is true
            this.premiseArray = shuffleArray(this.premiseArray);
        }
        for (let item of data.right || []) {
            // A response's category is its own id; the premises that belong in
            // it share that category.
            this.makeResponse(item.id, item.label, item.id);
            this.addCardFeedback(item);
        }
        this.question = data.statement || "";
        this.feedback = data.feedback || "";
    }

    addCardFeedback(item) {
        if (item.feedback) {
            this.cardFeedback[item.id] = {
                label: item.label,
                feedback: item.feedback,
            };
        }
    }

    /*
     * Create a draggable premise span and register it. Shared by the HTML and
     * JSON population paths.
     */
    makePremise(id, label, category, invisibleErrorDiv) {
        let replaceSpan = document.createElement("span");
        replaceSpan.innerHTML = label;
        replaceSpan.id = id;
        replaceSpan.setAttribute("draggable", "true");
        replaceSpan.classList.add("draggable-drag");
        replaceSpan.classList.add("premise");
        replaceSpan.tabIndex = 0;
        replaceSpan.setAttribute("role", "button");
        replaceSpan.dataset.category = category;
        replaceSpan.dataset.parent_id = this.divid;
        this.premiseArray.push(replaceSpan);
        this.updatePremiseAriaLabel(replaceSpan);
        this.setDragListeners(replaceSpan);
        // now create an error message for when the premise is dropped in the wrong place
        let errorMessage = document.createElement("div");
        errorMessage.classList.add("visuallyhidden");
        errorMessage.innerHTML =
            "Incorrect drop zone for " + replaceSpan.innerHTML;
        errorMessage.setAttribute("role", "alert");
        errorMessage.id = replaceSpan.id + "_error";
        invisibleErrorDiv.appendChild(errorMessage);
        return replaceSpan;
    }

    /*
     * Create a dropzone response span and register it. Shared by the HTML and
     * JSON population paths.
     */
    makeResponse(id, label, category) {
        let replaceSpan = document.createElement("span");
        replaceSpan.innerHTML = label;
        replaceSpan.id = id;
        replaceSpan.classList.add("draggable-drop", "drop-label", "response");
        // Responses enter the tab order only while a premise is selected.
        replaceSpan.tabIndex = -1;
        replaceSpan.setAttribute("role", "button");
        replaceSpan.dataset.category = category;
        replaceSpan.dataset.parent_id = this.divid;
        this.responseArray.push(replaceSpan);
        this.setDropListeners(replaceSpan);
        return replaceSpan;
    }

    getCategory(elem) {
        if (elem.dataset.category) {
            return elem.dataset.category;
        } else {
            // if no category then use the for attribute or the id
            // this is for backwards compatibility
            if (elem.hasAttribute("for")) {
                return elem.getAttribute("for");
            } else {
                return elem.id;
            }
        }
    }
    /*========================================
    == Create new HTML elements and replace ==
    ==      original element with them      ==
    ========================================*/
    createNewElements() {
        this.containerDiv = document.createElement("div");
        this.containerDiv.id = this.divid;
        this.containerDiv.classList.add("draggable-container");
        this.containerDiv.addEventListener("keydown", (ev) => {
            if (
                (ev.key === "Escape" || ev.key === "Esc") &&
                this.closeCardInfo({ restoreFocus: true })
            ) {
                ev.preventDefault();
            } else if (
                (ev.key === "Escape" || ev.key === "Esc") &&
                this.selectedPremise
            ) {
                ev.preventDefault();
                this.deselectPremise({ restoreFocus: true });
            }
        });
        // Any other click closes an open card feedback popover; clicks on the
        // info button or the popover itself don't propagate this far.
        document.addEventListener("click", () => this.closeCardInfo());
        this.keyboardInstructionDiv = document.createElement("div");
        this.keyboardInstructionDiv.classList.add("visuallyhidden");
        this.keyboardInstructionDiv.setAttribute("aria-live", "polite");
        this.keyboardInstructionDiv.setAttribute("aria-atomic", "true");
        this.containerDiv.appendChild(this.keyboardInstructionDiv);
        this.statementDiv = document.createElement("div");
        this.statementDiv.classList.add("cardsort-statement");
        this.statementDiv.classList.add("exercise-statement");
        try {
            this.statementDiv.innerHTML = this.question;
        } catch (error) {
            console.error("Error setting statementDiv innerHTML:", error);
        }
        this.containerDiv.appendChild(this.statementDiv);
        this.dragDropWrapDiv = document.createElement("div"); // Holds the draggables/dropzones, prevents feedback from bleeding in
        this.dragDropWrapDiv.style.display = "block";
        this.dragDropWrapDiv.classList.add("dragndrop-keyboard-surface");
        this.dragDropWrapDiv.tabIndex = -1;
        this.dragDropWrapDiv.addEventListener("keydown", (ev) => {
            this.handleKeyboardApplicationKeydown(ev);
        });
        this.containerDiv.appendChild(this.dragDropWrapDiv);
        this.draggableDiv = document.createElement("div");
        this.draggableDiv.classList.add("rsdraggable", "dragzone");
        this.addDragDivListeners();
        this.dropZoneDiv = document.createElement("div");
        this.dropZoneDiv.classList.add("rsdraggable");
        this.dragDropWrapDiv.appendChild(this.draggableDiv);
        this.dragDropWrapDiv.appendChild(this.dropZoneDiv);
        this.createButtons();
        this.checkServer("dragNdrop", true);
        if (eBookConfig.practice_mode) {
            this.finishSettingUp();
        }
        this.ivp = this.isValidPremise.bind(this);
        this.queueMathJax(this.containerDiv).then(() => {
            this.disablePremiseMathTabStops();
            this.updatePremiseAriaLabels();
        });
    }

    finishSettingUp() {
        this.appendReplacementSpans();
        this.createFeedbackDiv();
        console.log("Replacing origElem with containerDiv");
        this.origElem.parentNode.replaceChild(this.containerDiv, this.origElem);
        if (!this.hasStoredDropzones) {
            this.minheight = this.draggableDiv.offsetHeight;
            // Ensure MathJax has completed before adjusting the zone widths
            this.queueMathJax(this.containerDiv).then(() => {
                this.disablePremiseMathTabStops();
                this.updatePremiseAriaLabels();
                this.adjustDragDropWidths();
            });
        }
        this.draggableDiv.style.minHeight = this.minheight.toString() + "px";
        if (this.dropZoneDiv.offsetHeight > this.minheight) {
            this.dragDropWrapDiv.style.minHeight =
                this.dropZoneDiv.offsetHeight.toString() + "px";
        } else {
            this.dragDropWrapDiv.style.minHeight =
                this.minheight.toString() + "px";
        }
        this.draggableDiv.style.width = `${this.dragwidth}%`;
        this.dropZoneDiv.style.width = `${this.dropwidth}%`;
    }
    addDragDivListeners() {
        let self = this;
        this.draggableDiv.addEventListener(
            "dragover",
            function (ev) {
                ev.preventDefault();
                if (this.draggableDiv.classList.contains("possibleDrop")) {
                    return;
                }
                this.draggableDiv.classList.add("possibleDrop");
            }.bind(this),
        );
        this.draggableDiv.addEventListener(
            "drop",
            function (ev) {
                this.isAnswered = true;
                ev.preventDefault();
                this.setPointerDragActive(false);
                if (this.draggableDiv.classList.contains("possibleDrop")) {
                    this.draggableDiv.classList.remove("possibleDrop");
                }
                var data = ev.dataTransfer.getData("draggableID");
                var draggedSpan = document.getElementById(data);
                if (
                    !this.draggableDiv.contains(draggedSpan) &&
                    !this.strangerDanger(draggedSpan)
                ) {
                    // Make sure element isn't already there--prevents erros w/appending child
                    this.draggableDiv.appendChild(draggedSpan);
                    this.updatePremiseAriaLabel(draggedSpan);
                    this.adjustDragDropWidths();
                    this.minheight = this.draggableDiv.offsetHeight;
                    this.dragDropWrapDiv.style.minHeight =
                        this.minheight.toString() + "px";
                    this.logBookEvent({
                        event: "dragNdrop-drop",
                        div_id: this.divid,
                        act: `${data} -> dragzone`,
                    });
                }
            }.bind(this),
        );
        this.draggableDiv.addEventListener(
            "dragleave",
            function (e) {
                if (!this.draggableDiv.classList.contains("possibleDrop")) {
                    return;
                }
                this.draggableDiv.classList.remove("possibleDrop");
            }.bind(this),
        );
    }
    createButtons() {
        this.buttonDiv = document.createElement("div");
        this.buttonDiv.classList.add("dnd-button-container");
        this.submitButton = document.createElement("button"); // Check me button
        this.submitButton.textContent = t("msg_dragndrop_check_me");
        this.submitButton.setAttribute("class", "btn btn-success drag-button");
        this.submitButton.setAttribute("name", "do answer");
        this.submitButton.setAttribute("type", "button");
        this.submitButton.onclick = function () {
            this.checkCurrentAnswer();
            // Only count this as a try once the student has placed enough
            // blocks to be graded.
            if (this.enoughPlaced) {
                this.tries++;
            }
            this.renderFeedback();
            this.logCurrentAnswer();
        }.bind(this);
        this.resetButton = document.createElement("button"); // Check me button
        this.resetButton.textContent = t("msg_dragndrop_reset");
        this.resetButton.setAttribute(
            "class",
            "btn btn-default drag-button drag-reset",
        );
        this.resetButton.setAttribute("name", "do answer");
        this.resetButton.onclick = function () {
            this.resetDraggables();
        }.bind(this);
        this.buttonDiv.appendChild(this.submitButton);
        this.buttonDiv.appendChild(this.resetButton);
        this.containerDiv.appendChild(this.buttonDiv);
    }
    appendReplacementSpans() {
        if (
            this.answerState === undefined ||
            Object.keys(this.answerState).length === 0
        ) {
            this.answerState = {};
            for (let element of this.premiseArray) {
                this.draggableDiv.appendChild(element);
            }
            for (let element of this.responseArray) {
                this.dropZoneDiv.appendChild(element);
            }
        } else {
            let placedPremises = [];
            for (let response of this.responseArray) {
                this.dropZoneDiv.appendChild(response);
                if (this.answerState[response.id]) {
                    for (let premise of this.answerState[response.id]) {
                        placedPremises.push(premise);
                        let foundPremise = this.findPremise(premise);
                        if (foundPremise) {
                            response.appendChild(foundPremise);
                        } else {
                            console.warn(
                                `Premise with ID ${premise} not found in premiseArray`,
                            );
                        }
                    }
                }
            }
            for (let premise of this.premiseArray) {
                if (placedPremises.indexOf(premise.id) == -1) {
                    this.draggableDiv.appendChild(premise);
                }
            }
        }
        this.updatePremiseAriaLabels();
    }

    getResponseLabel(response) {
        if (!response) {
            return "";
        }
        const responseClone = response.cloneNode(true);
        for (const premise of responseClone.querySelectorAll(
            ".premise, .draggable-card-info",
        )) {
            premise.remove();
        }
        return getAccessibleElementText(responseClone);
    }

    updatePremiseAriaLabel(premise) {
        // Every move of a premise ends here. Feedback about where it was is
        // stale once it moves, and its info control would be left behind.
        let info = this.cardInfoFor(premise);
        if (info && premise.nextElementSibling !== info) {
            this.removeCardInfo(premise);
        }
        // A premise returned to the left column is no longer misplaced.
        if (premise.parentElement === this.draggableDiv) {
            this.clearPremiseIncorrect(premise);
        }
        const premiseLabel = getAccessibleElementText(premise);
        const response = this.responseArray.includes(premise.parentElement)
            ? premise.parentElement
            : null;
        const placementLabel = response
            ? "placed in " + this.getResponseLabel(response)
            : "unplaced";
        premise.setAttribute(
            "aria-label",
            premiseLabel + " matching premise, " + placementLabel,
        );
    }

    updatePremiseAriaLabels() {
        for (const premise of this.premiseArray) {
            this.updatePremiseAriaLabel(premise);
        }
    }

    findPremise(id) {
        for (let premise of this.premiseArray) {
            if (premise.id == id) {
                return premise;
            }
        }
    }

    countSavedPremises() {
        // Count how many premises are saved in the answerState
        let count = 0;
        let names = {};
        for (let response of this.answerState) {
            if (response.length > 0) {
                for (let premise of response) {
                    if (!names[premise]) {
                        count++;
                        names[premise] = true;
                    }
                }
            }
        }
        return count;
    }

    setDragListeners(dgSpan) {
        dgSpan.setAttribute("aria-pressed", "false");
        dgSpan.addEventListener("dragstart", (ev) => {
            this.deselectPremise();
            this.setPointerDragActive(true);
            ev.dataTransfer.setData("draggableID", ev.target.id);
        });
        dgSpan.addEventListener("dragend", () => {
            this.setPointerDragActive(false);
        });
        dgSpan.addEventListener("dragover", function (ev) {
            ev.preventDefault();
        });
        dgSpan.addEventListener(
            "drop",
            function (ev) {
                this.isAnswered = true;
                ev.preventDefault();
                this.setPointerDragActive(false);
                var data = ev.dataTransfer.getData("draggableID");
                var draggedSpan = document.getElementById(data);
                if (
                    draggedSpan != ev.target &&
                    !this.strangerDanger(draggedSpan)
                ) {
                    // Make sure element isn't already there--prevents errors w/appending child
                    this.draggableDiv.appendChild(draggedSpan);
                    this.updatePremiseAriaLabel(draggedSpan);
                }
            }.bind(this),
        );

        dgSpan.addEventListener("click", (ev) => {
            ev.preventDefault();
            if (this.selectedPremise === dgSpan) {
                this.deselectPremise();
            } else {
                this.selectPremise(dgSpan);
            }
        });

        // Enter or Space picks up a premise. Pressing the same key again puts
        // it down; Escape is handled at the component level so it also works
        // after focus has moved to a response or button.
        dgSpan.addEventListener("keydown", (ev) => {
            if (ev.target !== dgSpan) {
                return;
            }
            if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault();
                if (this.selectedPremise === dgSpan) {
                    this.deselectPremise();
                } else {
                    this.selectPremise(dgSpan);
                }
            } else if (
                !this.selectedPremise &&
                (ev.key === "ArrowUp" || ev.key === "ArrowDown")
            ) {
                ev.preventDefault();
                this.movePremiseFocus(dgSpan, ev.key === "ArrowDown");
            } else if (
                !this.selectedPremise &&
                (ev.key === "ArrowLeft" || ev.key === "ArrowRight")
            ) {
                ev.preventDefault();
                this.focusFirstPremiseInColumn(ev.key === "ArrowRight");
            }
        });
    }

    disablePremiseMathTabStops(root = this.containerDiv) {
        disableMathJaxTabStops(root, [".premise", ".response"]);
    }

    movePremiseFocus(premise, moveDown) {
        const premiseTabOrder = Array.from(
            this.containerDiv.querySelectorAll(".premise"),
        ).filter((item) => this.premiseArray.includes(item));
        const currentIndex = premiseTabOrder.indexOf(premise);
        if (currentIndex === -1) {
            return;
        }
        const targetIndex = Math.max(
            0,
            Math.min(
                currentIndex + (moveDown ? 1 : -1),
                premiseTabOrder.length - 1,
            ),
        );
        premiseTabOrder[targetIndex]?.focus();
    }

    focusFirstPremiseInColumn(rightColumn) {
        const column = rightColumn ? this.dropZoneDiv : this.draggableDiv;
        const firstPremise = Array.from(
            column.querySelectorAll(".premise"),
        ).find((item) => this.premiseArray.includes(item));
        firstPremise?.focus();
    }

    setDropListeners(dpSpan) {
        dpSpan.addEventListener(
            "dragover",
            function (ev) {
                this.isAnswered = true;
                ev.preventDefault();
                const dropTarget = ev.currentTarget;
                if (dropTarget.classList.contains("possibleDrop")) {
                    return;
                }
                if (dropTarget.classList.contains("draggable-drop")) {
                    dropTarget.classList.add("possibleDrop");
                }
            }.bind(this),
        );
        dpSpan.addEventListener(
            "dragleave",
            function (ev) {
                this.isAnswered = true;
                ev.preventDefault();
                const dropTarget = ev.currentTarget;
                if (!dropTarget.classList.contains("possibleDrop")) {
                    return;
                }
                dropTarget.classList.remove("possibleDrop");
            }.bind(this),
        );
        dpSpan.addEventListener(
            "drop",
            function (ev) {
                this.isAnswered = true;
                ev.preventDefault();
                this.setPointerDragActive(false);
                const dropTarget = ev.currentTarget;
                if (dropTarget.classList.contains("possibleDrop")) {
                    dropTarget.classList.remove("possibleDrop");
                }
                var data = ev.dataTransfer.getData("draggableID");
                var draggedSpan = document.getElementById(data);
                if (
                    dropTarget.classList.contains("draggable-drop") &&
                    !this.strangerDanger(draggedSpan)
                ) {
                    // Make sure element isn't already there--prevents errors w/appending child
                    dropTarget.appendChild(draggedSpan);
                    this.updatePremiseAriaLabel(draggedSpan);
                    // log a drop event
                    this.logBookEvent({
                        event: "dragNdrop-drop",
                        div_id: this.divid,
                        act: `${data} -> ${dropTarget.id}`,
                    });
                }
                this.queueMathJax(this.containerDiv).then(() => {
                    this.disablePremiseMathTabStops();
                    this.updatePremiseAriaLabels();
                    this.adjustDragDropWidths();
                });
            }.bind(this),
        );

        dpSpan.addEventListener("click", (ev) => {
            if (!this.selectedPremise || ev.target.closest(".premise")) {
                return;
            }
            ev.preventDefault();
            this.placeSelectedPremise(dpSpan);
        });

        // Add keyboard navigation for dropping premises
        dpSpan.addEventListener("keydown", (ev) => {
            if (ev.target !== dpSpan || !this.selectedPremise) {
                return;
            }
            if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault();
                this.placeSelectedPremise(dpSpan);
            } else if (ev.key === "Tab") {
                ev.preventDefault();
                this.moveResponseFocus(dpSpan, ev.shiftKey);
            } else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
                ev.preventDefault();
                this.moveSelectedPremiseVertically(ev.key === "ArrowDown");
            } else if (ev.key === "ArrowLeft") {
                ev.preventDefault();
                this.returnSelectedPremise();
            } else if (ev.key === "ArrowRight") {
                ev.preventDefault();
                this.moveSelectedPremiseRight(dpSpan);
            }
        });
        // Moving focus with Tab or Shift+Tab previews the selected premise in
        // the newly focused response, just as the vertical arrow keys do.
        dpSpan.addEventListener("focus", () => {
            if (this.selectedPremise) {
                this.setActiveResponse(dpSpan);
            }
        });
    }

    setPointerDragActive(active) {
        this.containerDiv.classList.toggle("pointer-drag-active", active);
    }

    announceKeyboardInstruction(message) {
        if (this.keyboardInstructionDiv) {
            this.keyboardInstructionDiv.textContent = message;
        }
    }

    enterKeyboardApplicationMode(premise) {
        if (!this.dragDropWrapDiv) {
            return;
        }
        const premiseLabel = getAccessibleElementText(premise);
        this.dragDropWrapDiv.tabIndex = 0;
        this.dragDropWrapDiv.setAttribute("role", "application");
        this.dragDropWrapDiv.setAttribute(
            "aria-label",
            `Drag and drop placement for ${premiseLabel}`,
        );
        if (this.activeResponse) {
            this.dragDropWrapDiv.setAttribute(
                "aria-activedescendant",
                this.activeResponse.id,
            );
        }
        this.announceKeyboardInstruction(
            `Moving ${premiseLabel}. Use arrow keys to choose a target, Enter to place, or Escape to cancel.`,
        );
        this.dragDropWrapDiv.focus();
    }

    exitKeyboardApplicationMode() {
        if (!this.dragDropWrapDiv) {
            return;
        }
        this.dragDropWrapDiv.removeAttribute("role");
        this.dragDropWrapDiv.removeAttribute("aria-label");
        this.dragDropWrapDiv.removeAttribute("aria-activedescendant");
        this.dragDropWrapDiv.tabIndex = -1;
    }

    focusKeyboardApplicationSurface() {
        if (this.selectedPremise && this.dragDropWrapDiv) {
            this.dragDropWrapDiv.focus();
        }
    }

    setActiveResponse(response, { movePremise = true } = {}) {
        if (!response) {
            return;
        }
        this.activeResponse = response;
        if (this.dragDropWrapDiv && this.selectedPremise) {
            this.dragDropWrapDiv.setAttribute(
                "aria-activedescendant",
                response.id,
            );
        }
        if (
            movePremise &&
            this.selectedPremise &&
            this.selectedPremise.parentElement !== response
        ) {
            this.moveSelectedPremise(response, response.id);
        }
    }

    moveActiveResponse({ moveBackward = false, wrap = false } = {}) {
        if (!this.selectedPremise || this.responseArray.length === 0) {
            return;
        }
        const offset = moveBackward ? -1 : 1;
        const currentIndex = this.responseArray.indexOf(this.activeResponse);
        let targetIndex;
        if (currentIndex === -1) {
            targetIndex = moveBackward ? this.responseArray.length - 1 : 0;
        } else {
            targetIndex = currentIndex + offset;
        }
        if (wrap) {
            targetIndex =
                (targetIndex + this.responseArray.length) %
                this.responseArray.length;
        } else {
            targetIndex = Math.max(
                0,
                Math.min(targetIndex, this.responseArray.length - 1),
            );
        }
        this.setActiveResponse(this.responseArray[targetIndex]);
        this.focusKeyboardApplicationSurface();
    }

    handleKeyboardApplicationKeydown(ev) {
        if (ev.target !== this.dragDropWrapDiv || !this.selectedPremise) {
            return;
        }
        if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            ev.stopPropagation();
            this.placeSelectedPremise(
                this.activeResponse || this.responseArray[0],
            );
        } else if (ev.key === "Escape" || ev.key === "Esc") {
            ev.preventDefault();
            ev.stopPropagation();
            this.deselectPremise({ restoreFocus: true });
        } else if (ev.key === "Tab") {
            ev.preventDefault();
            ev.stopPropagation();
            this.moveActiveResponse({ moveBackward: ev.shiftKey, wrap: true });
        } else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
            ev.preventDefault();
            ev.stopPropagation();
            this.moveActiveResponse({
                moveBackward: ev.key === "ArrowUp",
                wrap: false,
            });
        } else if (ev.key === "ArrowLeft") {
            ev.preventDefault();
            ev.stopPropagation();
            this.returnSelectedPremise();
            this.focusKeyboardApplicationSurface();
        } else if (ev.key === "ArrowRight") {
            ev.preventDefault();
            ev.stopPropagation();
            this.moveSelectedPremiseRight(
                this.activeResponse || this.responseArray[0],
            );
            this.focusKeyboardApplicationSurface();
        }
    }

    moveResponseFocus(response, moveBackward) {
        const currentIndex = this.responseArray.indexOf(response);
        const offset = moveBackward ? -1 : 1;
        const targetIndex =
            (currentIndex + offset + this.responseArray.length) %
            this.responseArray.length;
        this.responseArray[targetIndex]?.focus();
    }

    moveSelectedPremiseVertically(moveDown) {
        const premise = this.selectedPremise;
        if (!premise || this.responseArray.length === 0) {
            return;
        }

        const currentIndex = this.responseArray.indexOf(premise.parentElement);
        let targetIndex;
        if (currentIndex === -1) {
            targetIndex = moveDown ? 0 : this.responseArray.length - 1;
        } else {
            targetIndex = currentIndex + (moveDown ? 1 : -1);
            targetIndex = Math.max(
                0,
                Math.min(targetIndex, this.responseArray.length - 1),
            );
        }

        const response = this.responseArray[targetIndex];
        this.activeResponse = response;
        if (response !== premise.parentElement) {
            this.moveSelectedPremise(response, response.id);
        }
        response.focus();
    }

    returnSelectedPremise() {
        const premise = this.selectedPremise;
        if (!premise || premise.parentElement === this.draggableDiv) {
            return;
        }
        this.moveSelectedPremise(this.draggableDiv, "dragzone");
        this.announceKeyboardInstruction("Returned to unplaced list.");
    }

    moveSelectedPremiseRight(response) {
        const premise = this.selectedPremise;
        if (!premise || premise.parentElement !== this.draggableDiv) {
            return;
        }
        this.moveSelectedPremise(response, response.id);
    }

    moveSelectedPremise(destination, destinationName) {
        const premise = this.selectedPremise;
        if (!premise || premise.parentElement === destination) {
            return;
        }
        if (this.responseArray.includes(destination)) {
            this.activeResponse = destination;
        }
        destination.appendChild(premise);
        this.updatePremiseAriaLabel(premise);
        this.isAnswered = true;
        this.logBookEvent({
            event: "dragNdrop-drop",
            div_id: this.divid,
            act: `${premise.id} -> ${destinationName}`,
        });
        this.queueMathJax(this.containerDiv).then(() => {
            this.disablePremiseMathTabStops();
            this.updatePremiseAriaLabels();
            this.adjustDragDropWidths();
        });
    }

    placeSelectedPremise(response) {
        const premise = this.selectedPremise;
        if (!premise || this.strangerDanger(premise)) {
            return;
        }

        if (premise.parentElement === this.draggableDiv) {
            this.deselectPremise();
            premise.focus();
            return;
        }

        this.moveSelectedPremise(response, response.id);
        this.deselectPremise();
        premise.focus();
    }

    selectPremise(premise) {
        this.deselectPremise();
        this.selectedPremise = premise;
        premise.classList.add("selected");
        premise.setAttribute("aria-pressed", "true");
        const currentResponse = this.responseArray.includes(
            premise.parentElement,
        )
            ? premise.parentElement
            : this.responseArray[0];
        this.activeResponse = currentResponse || null;
        this.updateKeyboardNavigation();
        if (currentResponse && premise.parentElement !== currentResponse) {
            this.moveSelectedPremise(currentResponse, currentResponse.id);
        }
        this.enterKeyboardApplicationMode(premise);
    }

    deselectPremise({ restoreFocus = false } = {}) {
        const premise = this.selectedPremise;
        if (!premise) {
            return;
        }
        premise.classList.remove("selected");
        premise.setAttribute("aria-pressed", "false");
        this.selectedPremise = null;
        this.activeResponse = null;
        this.exitKeyboardApplicationMode();
        this.updateKeyboardNavigation();
        if (restoreFocus) {
            premise.focus();
        }
    }

    updateKeyboardNavigation() {
        const premiseTabIndex = this.selectedPremise ? -1 : 0;
        const responseTabIndex = this.selectedPremise ? 0 : -1;
        for (const premise of this.premiseArray) {
            premise.tabIndex = premiseTabIndex;
        }
        for (const response of this.responseArray) {
            response.tabIndex = responseTabIndex;
        }
    }

    adjustDragDropWidths() {
        // Temporarily minimize the dragzone width to the content
        this.draggableDiv.style.width = "fit-content";

        const dragzoneWidth = this.draggableDiv.offsetWidth;
        const totalWidth = this.dragDropWrapDiv.offsetWidth;

        let dragzonePercent = Math.ceil((dragzoneWidth / totalWidth) * 100);
        dragzonePercent = Math.max(28, Math.min(dragzonePercent, 48));
        const dropzonePercent = 100 - dragzonePercent - 4; // 4 accounts for zone padding

        this.dragwidth = dragzonePercent;
        this.dropwidth = dropzonePercent;

        this.draggableDiv.style.width = `${dragzonePercent}%`;
        this.dropZoneDiv.style.width = `${dropzonePercent}%`;
    }

    createFeedbackDiv() {
        if (!this.feedBackDiv) {
            this.feedBackDiv = document.createElement("div");
            this.feedBackDiv.id = this.divid + "_feedback";
            this.feedBackDiv.classList.add("exercise-content");
            this.feedBackDiv.setAttribute("aria-live", "polite");
            this.feedBackDiv.setAttribute("role", "status");
            this.containerDiv.appendChild(this.feedBackDiv);
        }
    }
    /*=======================
    == Auxiliary functions ==
    =======================*/
    /* leaving the name as is, because it reminds me of Isaiah! */
    strangerDanger(testSpan) {
        // Returns true if the test span doesn't belong to this instance of DragNDrop
        if (testSpan.dataset.parent_id != this.divid) {
            return true;
        } else {
            return false;
        }
    }
    /*==============================
    == Reset button functionality ==
    ==============================*/
    resetDraggables() {
        this.deselectPremise();
        this.dropZoneDiv.innerHTML = "";
        for (let response of this.responseArray) {
            response.classList.remove("drop-incorrect");
            this.dropZoneDiv.appendChild(response);
        }
        this.draggableDiv.innerHTML = "";
        // Shuffle the premiseArray if random is true
        if (this.random) {
            this.premiseArray = shuffleArray(this.premiseArray);
        }
        for (let premise of this.premiseArray) {
            // Clear any incorrect highlighting left over from a previous check
            this.clearPremiseIncorrect(premise);
            this.draggableDiv.appendChild(premise);
        }
        this.updatePremiseAriaLabels();
        this.answerState = {};
        // Start the "3 tries before red" cycle over after a reset
        this.tries = 0;
        this.clearCardInfo();
        this.feedBackDiv.style.display = "none";
        this.adjustDragDropWidths();
        this.minheight = this.draggableDiv.offsetHeight;
        this.dragDropWrapDiv.style.minHeight = this.minheight.toString() + "px";
        this.feedBackDiv.style.visibility = "hidden";
        this.logBookEvent({
            event: "dragNdrop-reset",
            div_id: this.divid,
            act: "reset",
        });
        this.setLocalStorage({ correct: "F" });
    }
    /*===========================
    == Evaluation and feedback ==
    ===========================*/
    // The responses in their on-screen order. The dropzone column also holds
    // the info controls of responses with feedback, so skip anything else.
    placedResponses() {
        return Array.from(this.dropZoneDiv.children).filter((el) =>
            this.responseArray.includes(el),
        );
    }

    getAllCategories() {
        this.categories = [];
        for (let response of this.placedResponses()) {
            this.categories.push(response.dataset.category);
        }
        return this.categories;
    }

    checkCurrentAnswer() {
        let categories = this.getAllCategories();
        this.correct = true;
        this.unansweredNum = 0;
        this.incorrectNum = 0;
        this.correctNum = 0;
        this.placedNum = 0;
        this.dragNum = this.premiseArray.length;
        // Distractors are premises whose category does not match any dropzone,
        // i.e. blocks that are not meant to be placed.
        let distractorNum = 0;

        for (let response of this.placedResponses()) {
            // ignore drop zone children that aren't premises
            for (let premise of Array.from(response.childNodes).filter(
                this.ivp,
            )) {
                this.placedNum++;
                if (premise.dataset.category == response.dataset.category) {
                    this.correctNum++;
                } else {
                    this.incorrectNum++;
                }
            }
        }
        for (let premise of this.premiseArray) {
            if (categories.indexOf(premise.dataset.category) == -1) {
                distractorNum++;
            }
        }
        for (let premise of Array.from(this.draggableDiv.childNodes).filter(
            this.ivp,
        )) {
            if (categories.indexOf(premise.dataset.category) == -1) {
                this.correctNum++;
            } else {
                this.unansweredNum++;
            }
        }
        // The student must attempt to place every block that belongs in a
        // dropzone (total premises minus the distractors) before we give any
        // correctness feedback.
        this.requiredPlacements = this.premiseArray.length - distractorNum;
        this.enoughPlaced = this.placedNum >= this.requiredPlacements;
        this.percent = this.correctNum / this.premiseArray.length;
        console.log(this.percent, this.incorrectNum, this.unansweredNum);
        if (this.percent < 1.0) {
            this.correct = false;
        }
        this.setLocalStorage({ correct: this.correct ? "T" : "F" });
    }

    isCorrectDrop(response) {
        // Returns true if all premises in the response are in the correct category
        // and all premises in the category are in the response
        // used by renderFeedback
        let correct = true;
        let correctPlacements = 0;
        for (let premise of Array.from(response.childNodes).filter(this.ivp)) {
            if (premise.dataset.category != response.dataset.category) {
                correct = false;
            } else {
                correctPlacements++;
            }
        }
        let catCount = 0;
        for (let premis of this.premiseArray) {
            if (premis.dataset.category == response.dataset.category) {
                catCount++;
            }
        }
        return correct && correctPlacements == catCount;
    }

    isValidPremise(premise) {
        if (this.premiseArray.includes(premise)) {
            return true;
        } else {
            return false;
        }
    }

    async logCurrentAnswer(sid) {
        let answer = JSON.stringify(this.answerState);
        let data = {
            event: "dragNdrop",
            act: answer,
            answer: answer,
            min_height: Math.round(this.minheight),
            drag_width: this.dragwidth,
            drop_width: this.dropwidth,
            div_id: this.divid,
            correct: this.correct,
            correctNum: this.correctNum,
            dragNum: this.dragNum,
        };
        if (typeof sid !== "undefined") {
            data.sid = sid;
        }
        await this.logBookEvent(data);
    }
    clearPremiseIncorrect(premise) {
        premise.classList.remove("drop-incorrect");
        premise.setAttribute("aria-invalid", "false");
        premise.removeAttribute("aria-errormessage");
        document
            .getElementById(premise.id + "_error")
            ?.classList.add("visuallyhidden");
    }
    clearIncorrectHighlights() {
        // Remove the red "drop-incorrect" highlighting and related a11y
        // attributes from every placed premise.
        for (let response of this.placedResponses()) {
            for (let premise of Array.from(response.childNodes).filter(
                this.ivp,
            )) {
                this.clearPremiseIncorrect(premise);
            }
        }
    }
    renderFeedback() {
        if (!this.feedBackDiv) {
            this.createFeedbackDiv();
        }
        // The reset button hides the feedback area with display:none, so make
        // sure it is shown again whenever we render feedback.
        this.feedBackDiv.style.display = "";
        this.feedBackDiv.style.visibility = "visible";
        this.clearCardInfo();

        // Requirement 1: don't give any correctness feedback until the student
        // has attempted to place all the blocks that belong in a dropzone.
        if (!this.enoughPlaced) {
            this.clearIncorrectHighlights();
            let remaining = this.requiredPlacements - this.placedNum;
            var msgPlaceMore = t("msg_dragndrop_place_more", remaining);
            setTimeout(() => {
                this.feedBackDiv.innerHTML = `<div class="para">${msgPlaceMore}</div>`;
            }, 10);
            this.feedBackDiv.className =
                "alert alert-warning draggable-feedback exercise-content";
            this.queueMathJax(this.feedBackDiv);
            return;
        }

        // Requirement 2: only color the misplaced blocks red once the student
        // has had at least MIN_TRIES_FOR_COLOR gradeable tries.
        let showColors = this.tries >= MIN_TRIES_FOR_COLOR;
        for (let response of this.placedResponses()) {
            // iterate over all the premises in the response
            for (let premise of Array.from(response.childNodes).filter(
                this.ivp,
            )) {
                // if the premise is not in the correct category, add the class
                if (
                    showColors &&
                    premise.dataset.category != response.dataset.category
                ) {
                    premise.classList.add("drop-incorrect");
                    premise.setAttribute("aria-invalid", "true");
                    premise.setAttribute(
                        "aria-errormessage",
                        premise.id + "_error",
                    );
                    document
                        .getElementById(premise.id + "_error")
                        .classList.remove("visuallyhidden");
                } else {
                    this.clearPremiseIncorrect(premise);
                }
            }
        }
        if (this.correct) {
            var msgCorrect = t("msg_dragndrop_correct_answer");
            setTimeout(() => {
                this.feedBackDiv.innerHTML = msgCorrect;
            }, 10);
            this.feedBackDiv.className =
                "alert alert-info draggable-feedback exercise-content";
        } else {
            var msgIncorrect = t(
                "msg_dragndrop_incorrect_answer",
                this.correctNum,
                this.incorrectNum,
                this.dragNum,
                this.unansweredNum,
            );
            // this.feedback comes from the author (a hint maybe).
            // Typeset once the delayed write has put the feedback's math in place.
            setTimeout(() => {
                this.feedBackDiv.innerHTML = `<div class="para">${msgIncorrect}</div> ${this.feedback}`;
                this.queueMathJax(this.feedBackDiv);
            }, 10);
            // Feedback on individual cards says which cards are wrong, so like
            // the red coloring it waits for MIN_TRIES_FOR_COLOR tries.
            if (showColors) {
                this.addCardInfo();
            }
            this.feedBackDiv.className =
                "alert alert-danger draggable-feedback exercise-content";
        }
    }
    /*
     * Cards that are out of place: a premise that is not in the response it
     * belongs in (or a distractor that was placed), and a response whose
     * contents are wrong.
     */
    misplacedCards() {
        let cards = [];
        for (let premise of this.premiseArray) {
            let parent = premise.parentElement;
            let placedIn = this.responseArray.includes(parent) ? parent : null;
            let isDistractor = !this.responseArray.some(
                (r) => r.dataset.category == premise.dataset.category,
            );
            let misplaced = placedIn
                ? placedIn.dataset.category != premise.dataset.category
                : !isDistractor;
            if (misplaced) cards.push(premise);
        }
        for (let response of this.responseArray) {
            if (!this.isCorrectDrop(response)) cards.push(response);
        }
        return cards;
    }

    /*
     * Give every misplaced card that has author feedback an info button (a
     * disclosure) that shows the feedback in a popover below the card. Cards
     * have role=button, and a button nested in one is hidden from screen
     * readers, so the control is a sibling of the card instead: a zero height
     * box that CSS draws onto the card. A premise's comes after it, at its
     * bottom-right corner. A response's comes before it, at its top-right
     * corner beside its label, clear of the last premise placed in it.
     */
    addCardInfo() {
        for (let card of this.misplacedCards()) {
            let entry = this.cardFeedback[card.id];
            if (!entry) continue;
            let info = document.createElement("div");
            info.classList.add("draggable-card-info");
            info.dataset.card = card.id;
            let button = document.createElement("button");
            button.type = "button";
            button.classList.add("draggable-card-info-button");
            let cardLabel = this.premiseArray.includes(card)
                ? getAccessibleElementText(card)
                : this.getResponseLabel(card);
            button.setAttribute(
                "aria-label",
                t("msg_dragndrop_card_feedback", cardLabel.trim()),
            );
            button.title = t("msg_dragndrop_card_feedback_tip");
            button.setAttribute("aria-expanded", "false");
            button.setAttribute("aria-controls", card.id + "_info");
            button.innerHTML = '<span aria-hidden="true">i</span>';
            button.addEventListener("click", (ev) => {
                // Inside a response, a click would otherwise place the
                // selected premise.
                ev.stopPropagation();
                this.toggleCardInfo(card);
            });
            let popover = document.createElement("div");
            popover.id = card.id + "_info";
            popover.classList.add("draggable-card-info-popover");
            popover.hidden = true;
            popover.innerHTML = entry.feedback;
            popover.addEventListener("click", (ev) => ev.stopPropagation());
            info.append(button, popover);
            card.classList.add("has-card-info");
            if (this.premiseArray.includes(card)) {
                card.after(info);
            } else {
                info.classList.add("for-response");
                card.before(info);
            }
            this.queueMathJax(popover);
        }
    }

    cardInfoFor(card) {
        if (!this.containerDiv) return null;
        return Array.from(
            this.containerDiv.querySelectorAll(".draggable-card-info"),
        ).find((info) => info.dataset.card === card.id);
    }

    removeCardInfo(card) {
        this.cardInfoFor(card)?.remove();
        card.classList.remove("has-card-info");
    }

    clearCardInfo() {
        for (let info of this.containerDiv.querySelectorAll(
            ".draggable-card-info",
        )) {
            info.remove();
        }
        for (let card of this.containerDiv.querySelectorAll(".has-card-info")) {
            card.classList.remove("has-card-info");
        }
    }

    // Open or close a card's feedback popover. Returns false if it has none.
    toggleCardInfo(card) {
        let info = this.cardInfoFor(card);
        if (!info) return false;
        let popover = info.querySelector(".draggable-card-info-popover");
        let opening = popover.hidden;
        this.closeCardInfo();
        popover.hidden = !opening;
        info.classList.toggle("open", opening);
        info.querySelector("button").setAttribute(
            "aria-expanded",
            String(opening),
        );
        return true;
    }

    // Close any open popover, optionally moving focus back to its button if
    // focus was inside it. Returns true if one was open.
    closeCardInfo({ restoreFocus = false } = {}) {
        let closed = false;
        for (let info of this.containerDiv.querySelectorAll(
            ".draggable-card-info.open",
        )) {
            let button = info.querySelector("button");
            let hadFocus = info.contains(document.activeElement);
            info.classList.remove("open");
            info.querySelector(".draggable-card-info-popover").hidden = true;
            button.setAttribute("aria-expanded", "false");
            if (restoreFocus && hadFocus) button.focus();
            closed = true;
        }
        return closed;
    }

    /*===================================
    === Checking/restoring from storage ===
    ===================================*/
    restoreAnswers(data) {
        // Restore answers from storage retrieval done in RunestoneBase
        this.hasStoredDropzones = true;
        this.minheight = data.min_height;
        this.dragwidth = data.drag_width;
        this.dropwidth = data.drop_width;
        this.answerState = JSON.parse(data.answer);
        this.correct = data.correct;
        this.finishSettingUp();
    }

    checkLocalStorage() {
        if (this.graderactive) {
            this.finishSettingUp();
            return;
        }
        var storedObj;
        this.hasStoredDropzones = false;
        var len = localStorage.length;
        if (len > 0) {
            var ex = localStorage.getItem(this.localStorageKey());
            if (ex !== null) {
                this.hasStoredDropzones = true;
                let error = false;
                try {
                    storedObj = JSON.parse(ex);
                    this.minheight = storedObj.min_height;
                    this.dragwidth = storedObj.drag_width;
                    this.dropwidth = storedObj.drop_width;
                } catch (err) {
                    // error while parsing; likely due to bad value stored in storage
                    console.log(
                        `Error parsing stored DragNDrop data for ${this.divid}: ${err}`,
                    );
                    error = true;
                }
                if (error || storedObj.timestamp < eBookConfig.termStartDate) {
                    localStorage.removeItem(this.localStorageKey());
                    this.hasStoredDropzones = false;
                    this.finishSettingUp();
                    return;
                }
                localStorage.removeItem(this.localStorageKey());
                this.answerState = storedObj.answer;
                if (this.useRunestoneServices) {
                    // store answer in database
                    let answer = JSON.stringify(this.answerState);
                    this.logBookEvent({
                        event: "dragNdrop",
                        act: answer,
                        answer: answer,
                        min_height: Math.round(this.minheight),
                        drag_width: this.dragwidth,
                        drop_width: this.dropwidth,
                        div_id: this.divid,
                        correct: storedObj.correct,
                    });
                }
            }
        }
        this.finishSettingUp();
    }

    setLocalStorage(data) {
        if (data.answer === undefined) {
            // If we didn't load from the server, we must generate the data
            this.answerState = {};
            for (let response of this.placedResponses()) {
                this.answerState[response.id] = [];
                for (let premise of response.childNodes) {
                    if (
                        premise.nodeType !== Node.TEXT_NODE &&
                        this.premiseArray.includes(premise)
                    ) {
                        this.answerState[response.id].push(premise.id);
                    }
                }
            }
        }
        var timeStamp = new Date();
        var correct = data.correct;
        var storageObj = {
            answer: this.answerState,
            min_height: this.minheight,
            timestamp: timeStamp,
            correct: correct,
            drag_width: this.dragwidth,
            drop_width: this.dropwidth,
        };
        localStorage.setItem(
            this.localStorageKey(),
            JSON.stringify(storageObj),
        );
    }

    disableInteraction() {
        this.resetButton.style.display = "none";
        for (var i = 0; i < this.premiseArray.length; i++) {
            // No more dragging
            this.premiseArray[i].draggable = false;
            this.premiseArray[i].style.cursor = "initial";
        }
    }
}

function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        // Generate a random index between 0 and i
        const j = Math.floor(Math.random() * (i + 1));
        // Swap elements at indices i and j
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

/*=================================
== Find the custom HTML tags and ==
==   execute our code on them    ==
=================================*/
document.addEventListener("runestone:login-complete", function () {
    const elements = document.querySelectorAll("[data-component=dragndrop]");
    elements.forEach((element) => {
        const opts = {
            orig: element,
            useRunestoneServices: eBookConfig.useRunestoneServices,
        };
        if (!element.closest("[data-component=timedAssessment]")) {
            // If this element exists within a timed component, don't render it here
            try {
                window.componentMap[element.id] = new DragNDrop(opts);
            } catch (err) {
                console.log(
                    `Error rendering DragNDrop Problem ${element.id}: ${err}`,
                );
            }
        }
    });
});
