"use strict";

const DEFAULTS = { position: 1 };
const form = document.getElementById("options");

for (const el of document.querySelectorAll("[data-i18n]")) {
  el.textContent = browser.i18n.getMessage(el.dataset.i18n);
}

browser.storage.local.get(DEFAULTS).then(({ position }) => {
  const input = form.querySelector(`input[name="position"][value="${position}"]`);
  if (input) {
    input.checked = true;
  }
});

form.addEventListener("change", event => {
  if (event.target.name === "position") {
    browser.storage.local.set({ position: Number(event.target.value) });
  }
});
