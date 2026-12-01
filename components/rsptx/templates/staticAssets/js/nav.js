/* nav.js — Runestone's replacement for the Bootstrap JavaScript bundle.
   Loaded by _base.html and admin/auth/_auth_base.html.

   Implements the small set of behaviors our templates (and the book
   component bundles loaded on assignment pages) actually used from
   Bootstrap:

     - data-toggle="dropdown"  navbar dropdown menus
     - data-toggle="collapse"  mobile navbar hamburger, profile delete form
     - data-dismiss="alert"    dismissible alerts
     - data-toggle="tab"       tabbedStuff book component
     - $.fn.modal shim         activecode assignment feedback dialog
*/
(function () {
    "use strict";

    /* A dropdown is a disclosure: a toggle button and its .dropdown-menu,
       both children of one container.  The toggle's aria-expanded must
       follow the menu, or screen readers announce it as collapsed while it
       is open. */
    const DROPDOWN_TOGGLE = '[data-toggle="dropdown"]';

    function closeDropdown(container) {
        const menu = container.querySelector(".dropdown-menu");
        if (menu) {
            menu.classList.remove("show");
        }
        // Bootstrap 3 plugins from book bundles mark the open state on the
        // parent element instead
        container.classList.remove("open", "show");
        const toggle = container.querySelector(DROPDOWN_TOGGLE);
        if (toggle) {
            toggle.setAttribute("aria-expanded", "false");
        }
    }

    function closeAllDropdowns() {
        document
            .querySelectorAll(".dropdown-menu.show")
            .forEach((menu) => menu.classList.remove("show"));
        document
            .querySelectorAll(".dropdown.open, .nav-item.open")
            .forEach((el) => el.classList.remove("open"));
        document
            .querySelectorAll(DROPDOWN_TOGGLE + '[aria-expanded="true"]')
            .forEach((toggle) => toggle.setAttribute("aria-expanded", "false"));
    }

    function showTab(toggle) {
        // Deactivate siblings within the enclosing nav, activate this tab
        const nav = toggle.closest(".nav-tabs, .nav");
        if (nav) {
            nav.querySelectorAll(".active").forEach((el) =>
                el.classList.remove("active")
            );
        }
        toggle.classList.add("active");
        if (toggle.parentElement && toggle.parentElement.tagName === "LI") {
            toggle.parentElement.classList.add("active");
        }

        const paneSelector = toggle.getAttribute("href") || toggle.dataset.target;
        const pane = paneSelector && document.querySelector(paneSelector);
        if (pane && pane.parentElement) {
            pane.parentElement
                .querySelectorAll(":scope > .tab-pane.active")
                .forEach((el) => el.classList.remove("active"));
            pane.classList.add("active");
        }

        // tabbedStuff listens for Bootstrap's shown.bs.tab jQuery event
        if (window.jQuery) {
            window.jQuery(toggle).trigger("shown.bs.tab");
        }
    }

    document.addEventListener("click", function (e) {
        const dropdownToggle = e.target.closest(DROPDOWN_TOGGLE);
        if (dropdownToggle) {
            e.preventDefault();
            const parent = dropdownToggle.parentElement;
            const menu = parent && parent.querySelector(".dropdown-menu");
            if (menu) {
                const wasOpen = menu.classList.contains("show");
                closeAllDropdowns();
                if (!wasOpen) {
                    menu.classList.add("show");
                    dropdownToggle.setAttribute("aria-expanded", "true");
                }
            }
            return;
        }

        // Any other click closes open dropdowns (clicking a dropdown-item
        // is a navigation, so closing is fine there too)
        closeAllDropdowns();

        const collapseToggle = e.target.closest('[data-toggle="collapse"]');
        if (collapseToggle) {
            const targetSel =
                collapseToggle.dataset.target ||
                collapseToggle.getAttribute("href");
            const target = targetSel && document.querySelector(targetSel);
            if (target) {
                e.preventDefault();
                const open = target.classList.toggle("show");
                collapseToggle.setAttribute("aria-expanded", open ? "true" : "false");
            }
            return;
        }

        const tabToggle = e.target.closest('[data-toggle="tab"]');
        if (tabToggle) {
            e.preventDefault();
            showTab(tabToggle);
            return;
        }

        const alertDismiss = e.target.closest('[data-dismiss="alert"]');
        if (alertDismiss) {
            const alertBox = alertDismiss.closest(".alert");
            if (alertBox) {
                alertBox.remove();
            }
            return;
        }

        const modalDismiss = e.target.closest('[data-dismiss="modal"]');
        if (modalDismiss) {
            const modal = modalDismiss.closest(".modal");
            if (modal) {
                hideModal(modal);
            }
        }
    });

    // A menu left open once keyboard focus moves on covers whatever the
    // reader tabbed to, so close it when focus leaves its dropdown.  Ignore
    // focus going nowhere (relatedTarget null): that is a click on plain page
    // text, which the click handler deals with, or a switch to another window,
    // and the menu should still be open on the way back.
    document.addEventListener("focusout", function (e) {
        const next = e.relatedTarget;
        const part = next && e.target.closest(DROPDOWN_TOGGLE + ", .dropdown-menu");
        const container = part && part.parentElement;
        if (container && !container.contains(next)) {
            closeDropdown(container);
        }
    });

    document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
            // Escape from inside a menu goes back to its toggle.  Move focus
            // before closing: the item that has it is about to be hidden, and
            // focus on a hidden element is lost to the keyboard user.
            const menu =
                document.activeElement &&
                document.activeElement.closest(".dropdown-menu");
            const toggle =
                menu && menu.parentElement.querySelector(DROPDOWN_TOGGLE);
            if (toggle) {
                toggle.focus();
            }
            closeAllDropdowns();
            document
                .querySelectorAll(".modal.show")
                .forEach((modal) => hideModal(modal));
        }
    });

    /* ----- minimal modal implementation ----- */

    function showModal(el) {
        if (!el.parentNode) {
            document.body.appendChild(el);
        }
        el.style.display = "block";
        el.classList.add("show");
        document.body.classList.add("modal-open");

        if (!el._rsBackdrop) {
            const backdrop = document.createElement("div");
            backdrop.className = "modal-backdrop";
            document.body.appendChild(backdrop);
            el._rsBackdrop = backdrop;
        }

        // Clicking outside the dialog closes the modal
        el.addEventListener("mousedown", function (e) {
            if (e.target === el) {
                hideModal(el);
            }
        });
    }

    function hideModal(el) {
        el.style.display = "none";
        el.classList.remove("show");
        document.body.classList.remove("modal-open");
        if (el._rsBackdrop) {
            el._rsBackdrop.remove();
            el._rsBackdrop = null;
        }
    }

    // jQuery plugin shim: book component bundles (activecode assignment
    // feedback) call $(html).modal()
    if (window.jQuery && !window.jQuery.fn.modal) {
        window.jQuery.fn.modal = function (action) {
            return this.each(function () {
                if (action === "hide") {
                    hideModal(this);
                } else {
                    showModal(this);
                }
            });
        };
    }
})();
