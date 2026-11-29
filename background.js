"use strict";

/**
 * Cards View Delete Button — background script
 *
 * Starts the Experiment API with the stored settings and forwards later
 * setting changes from the options page.
 *
 * Runs on every background start (Thunderbird start, install, update and
 * re-enable), so no runtime.onStartup / onInstalled listeners are needed.
 */

const DEFAULTS = { position: 1 };

browser.storage.local.get(DEFAULTS)
  .then(({ position }) => browser.cardsDelete.inject(position))
  .catch(error => console.error("Cards View Delete Button: init failed", error));

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "position" in changes) {
    browser.cardsDelete.setPosition(changes.position.newValue ?? DEFAULTS.position);
  }
});
