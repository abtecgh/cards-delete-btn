"use strict";

/**
 * Cards View Delete Button — Experiment API (parent process)
 *
 * Adds a delete button to every message card in Thunderbird's Cards View
 * (the thread list inside about:3pane). The message is deleted with
 * folder.deleteMessages(), so that
 *   - the current selection is not changed, and
 *   - the deletion can be undone with Ctrl+Z.
 *
 * Everything this script adds to Thunderbird's UI is removed again when the
 * extension is disabled, updated or uninstalled.
 */

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { ExtensionSupport } = ChromeUtils.importESModule(
  "resource:///modules/ExtensionSupport.sys.mjs"
);

const WINDOW_LISTENER_ID = "cardsDeleteBtn";
const BUTTON_CLASS = "cards-delete-btn";
const CARD_SELECTOR = "[is='thread-card']";
const POSITIONS = [1, 2, 3];
const DEFAULT_POSITION = 1;

/** How long to keep looking for about:3pane in a new mail window. */
const FIND_3PANE_INTERVAL_MS = 500;
const FIND_3PANE_ATTEMPTS = 30;

// Trash icon — path data from Thunderbird's own icon
// mail/themes/shared/mail/icons/new/compact/trash.svg (MPL 2.0).
// Embedded inline so it neither depends on chrome:// paths nor on
// -moz-context-properties.
const TRASH_ICON_PATHS = [
  {
    className: "cdb-fill",
    d: "M4 3c-.554 0-1 .446-1 1v1h10V4c0-.554-.446-1-1-1Zm0 3v7c0 .554.446 1 1 1h6c.554 0 1-.446 1-1V6Z",
  },
  {
    className: "cdb-outline",
    d: "M7 1c-.545 0-1 .455-1 1H4c-1.1 0-2 .9-2 2v1c0 .545.455 1 1 1v7c0 1.1.9 2 2 2h6c1.1 0 2-.9 2-2V6c.545 0 1-.455 1-1V4c0-1.1-.9-2-2-2h-2c0-.545-.455-1-1-1ZM4 3h8c.563 0 1 .437 1 1v1H3V4c0-.563.437-1 1-1Zm0 3h8v7c0 .563-.437 1-1 1H5c-.563 0-1-.437-1-1Zm2.5 1a.5.5 0 0 0-.5.5v5a.5.5 0 0 0 .5.5.5.5 0 0 0 .5-.5v-5a.5.5 0 0 0-.5-.5Zm3 0a.5.5 0 0 0-.5.5v5a.5.5 0 0 0 .5.5.5.5 0 0 0 .5-.5v-5a.5.5 0 0 0-.5-.5Z",
  },
];

const BUTTON_CSS = `
  .${BUTTON_CLASS} {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    margin: -3px 0 -3px 4px;
    padding: 0;
    box-sizing: border-box;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: currentColor;
    opacity: 0.6;
    cursor: pointer;
  }

  .${BUTTON_CLASS}:hover,
  .${BUTTON_CLASS}:focus-visible {
    opacity: 1;
    background: rgba(204, 51, 51, 0.15);
    color: #cc3333;
  }

  .${BUTTON_CLASS} svg {
    width: 16px;
    height: 16px;
    pointer-events: none;
  }

  .${BUTTON_CLASS} .cdb-fill {
    fill: currentColor;
    fill-opacity: 0.15;
  }

  .${BUTTON_CLASS}:hover .cdb-fill {
    fill-opacity: 0.3;
  }

  .${BUTTON_CLASS} .cdb-outline {
    fill: currentColor;
  }

  /* Row 2: right-aligned at the end of the subject row */
  .${BUTTON_CLASS}.cdb-row2 {
    margin-inline-start: auto;
  }

  /* Row 3, and fallback when the expected element is missing */
  .${BUTTON_CLASS}.cdb-floating {
    position: absolute;
    z-index: 1;
    margin: 0;
  }

  .${BUTTON_CLASS}.cdb-floating.cdb-top {
    top: 4px;
    inset-inline-end: 4px;
  }

  .${BUTTON_CLASS}.cdb-floating.cdb-bottom {
    bottom: 4px;
    inset-inline-end: 80px;
  }
`;

function normalizePosition(value) {
  const n = Number(value);
  return POSITIONS.includes(n) ? n : DEFAULT_POSITION;
}

/**
 * Manages the delete buttons in all mail windows.
 */
class CardsDeleteController {
  constructor(extension) {
    this.extension = extension;
    this.position = DEFAULT_POSITION;
    this.started = false;
    /** @type {Map<Window, Function>} outer mail window -> cleanup function */
    this.mailWindows = new Map();
    /** @type {Map<Window, Function>} about:3pane window -> cleanup function */
    this.threePanes = new Map();
  }

  get label() {
    return this.extension.localizeMessage("deleteButtonLabel") || "Delete message";
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  start(position) {
    this.position = normalizePosition(position);
    if (this.started) {
      this.repositionAll();
      return;
    }
    this.started = true;

    // Called for already open windows as well as for windows opened later.
    ExtensionSupport.registerWindowListener(WINDOW_LISTENER_ID, {
      chromeURLs: ["chrome://messenger/content/messenger.xhtml"],
      onLoadWindow: win => this.watchMailWindow(win),
      onUnloadWindow: win => this.unwatchMailWindow(win),
    });
  }

  stop() {
    if (!this.started) {
      return;
    }
    this.started = false;

    ExtensionSupport.unregisterWindowListener(WINDOW_LISTENER_ID);
    for (const win of [...this.mailWindows.keys()]) {
      this.unwatchMailWindow(win);
    }
    for (const win of [...this.threePanes.keys()]) {
      this.detach3Pane(win);
    }
  }

  setPosition(position) {
    this.position = normalizePosition(position);
    this.repositionAll();
  }

  // ---------------------------------------------------------------------------
  // Mail windows: find the about:3pane documents inside them
  // ---------------------------------------------------------------------------

  watchMailWindow(win) {
    if (this.mailWindows.has(win)) {
      return;
    }

    const findThreePanes = () => {
      for (const frame of win.document.querySelectorAll("browser, iframe")) {
        let contentWin;
        try {
          contentWin = frame.contentWindow;
        } catch (_) {
          continue; // frame not accessible (yet)
        }
        if (contentWin?.location?.href?.startsWith("about:3pane")) {
          this.attach3Pane(contentWin);
        }
      }
    };

    findThreePanes();

    // New mail tabs add new browsers; switching tabs may load about:3pane.
    const observer = new win.MutationObserver(findThreePanes);
    observer.observe(win.document.documentElement, { childList: true, subtree: true });

    const tabmail = win.document.getElementById("tabmail");
    const onTabSelect = () => win.setTimeout(findThreePanes, 300);
    tabmail?.addEventListener("select", onTabSelect);

    // about:3pane loads asynchronously without changing the outer DOM,
    // so keep looking for a short while after the window opened.
    let attempts = 0;
    const timer = win.setInterval(() => {
      findThreePanes();
      if (++attempts >= FIND_3PANE_ATTEMPTS) {
        win.clearInterval(timer);
      }
    }, FIND_3PANE_INTERVAL_MS);

    this.mailWindows.set(win, () => {
      observer.disconnect();
      tabmail?.removeEventListener("select", onTabSelect);
      win.clearInterval(timer);
    });
  }

  unwatchMailWindow(win) {
    this.mailWindows.get(win)?.();
    this.mailWindows.delete(win);

    for (const threePane of [...this.threePanes.keys()]) {
      let parent = null;
      try {
        parent = threePane.browsingContext?.topChromeWindow;
      } catch (_) {
        // window already gone
      }
      if (!parent || parent === win) {
        this.detach3Pane(threePane);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // about:3pane: add buttons to the cards
  // ---------------------------------------------------------------------------

  attach3Pane(win) {
    if (this.threePanes.has(win)) {
      return;
    }
    const doc = win.document;

    const style = doc.createElement("style");
    style.textContent = BUTTON_CSS;
    (doc.head ?? doc.documentElement).append(style);

    const processCards = () => {
      for (const card of doc.querySelectorAll(CARD_SELECTOR)) {
        if (!card.querySelector(`.${BUTTON_CLASS}`)) {
          this.addButton(card, win);
        }
      }
    };

    processCards();

    // The card list is virtualised: cards are created while scrolling.
    const observer = new win.MutationObserver(processCards);
    observer.observe(doc.documentElement, { childList: true, subtree: true });

    const onUnload = () => this.detach3Pane(win);
    win.addEventListener("unload", onUnload, { once: true });

    this.threePanes.set(win, () => {
      observer.disconnect();
      win.removeEventListener("unload", onUnload);
      style.remove();
      for (const btn of doc.querySelectorAll(`.${BUTTON_CLASS}`)) {
        btn.remove();
      }
      for (const el of doc.querySelectorAll("[data-cdb-relative]")) {
        el.style.removeProperty("position");
        el.removeAttribute("data-cdb-relative");
      }
    });
  }

  detach3Pane(win) {
    try {
      this.threePanes.get(win)?.();
    } catch (_) {
      // document already unloaded — nothing left to clean up
    }
    this.threePanes.delete(win);
  }

  addButton(card, win) {
    const doc = win.document;
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = BUTTON_CLASS;
    btn.title = this.label;
    btn.setAttribute("aria-label", this.label);
    btn.append(createTrashIcon(doc));

    // Capture phase + stopPropagation: the card's own handler must not
    // change the selection.
    btn.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      deleteMessage(card, win);
    }, { capture: true });

    this.placeButton(card, btn, win);
  }

  /** Moves the button into the configured row (1, 2 or 3). */
  placeButton(card, btn, win) {
    btn.classList.remove("cdb-row1", "cdb-row2", "cdb-floating", "cdb-top", "cdb-bottom");

    if (this.position === 1) {
      const date = card.querySelector(".date");
      if (date) {
        btn.classList.add("cdb-row1");
        date.after(btn);
        return;
      }
    } else if (this.position === 2) {
      const subjectRow = card.querySelectorAll(".thread-card-row")[1];
      if (subjectRow) {
        btn.classList.add("cdb-row2");
        subjectRow.append(btn);
        return;
      }
    }

    // Row 3, or fallback (top corner) if the expected element is missing.
    const container = card.querySelector(".card-container") ?? card;
    if (win.getComputedStyle(container).position === "static") {
      container.style.position = "relative";
      container.setAttribute("data-cdb-relative", "");
    }
    btn.classList.add("cdb-floating", this.position === 3 ? "cdb-bottom" : "cdb-top");
    container.append(btn);
  }

  repositionAll() {
    for (const win of this.threePanes.keys()) {
      for (const btn of win.document.querySelectorAll(`.${BUTTON_CLASS}`)) {
        const card = btn.closest(CARD_SELECTOR);
        if (card) {
          this.placeButton(card, btn, win);
        }
      }
    }
  }
}

function createTrashIcon(doc) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  for (const { className, d } of TRASH_ICON_PATHS) {
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("class", className);
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/** Moves the message shown in `card` to the trash (undoable). */
function deleteMessage(card, win) {
  const index = card.index;
  if (typeof index !== "number" || index < 0) {
    return;
  }

  const msgHdr = win.gDBView?.getMsgHdrAt(index);
  if (!msgHdr?.folder) {
    return;
  }

  // The msgWindow is required for the undo manager (Ctrl+Z).
  const msgWindow = win.browsingContext?.topChromeWindow?.msgWindow ?? null;

  msgHdr.folder.deleteMessages(
    [msgHdr],
    msgWindow,
    false, // deleteStorage: false = move to trash
    false, // isMove
    null,  // listener
    true   // allowUndo
  );
}

// -----------------------------------------------------------------------------
// Experiment API
// -----------------------------------------------------------------------------

this.cardsDelete = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    if (!this.controller) {
      this.controller = new CardsDeleteController(context.extension);
    }
    const controller = this.controller;

    return {
      cardsDelete: {
        async inject(position) {
          controller.start(position);
        },
        async setPosition(position) {
          controller.setPosition(position);
        },
      },
    };
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown) {
      return; // Thunderbird is closing, no need to clean up the UI
    }
    this.controller?.stop();
    this.controller = null;

    // Make sure an updated version of this script is loaded next time,
    // instead of a stale copy from the startup cache.
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }
};
