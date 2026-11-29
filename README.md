# Cards View Delete Button — Thunderbird Extension

Adds a delete (trash) button to each message card in Thunderbird's **Cards View**, so you can delete emails without selecting them first or reaching for the keyboard.

![Cards View Delete Button in action](screenshot.png)

## The problem

Thunderbird's Cards View (the modern card-style message list) has no quick-delete button on each card. You have to first click a card to select it, then press `Delete` or use the toolbar. This extension adds a small trash icon directly on each card.

## Features

- Trash button on every card in Cards View — click it to move that message to the Trash
- Works on any card, regardless of which one is selected; the selection is not changed
- Undo with `Ctrl+Z`
- Uses Thunderbird's own trash icon, follows the light/dark theme, turns red on hover
- Configurable position (options page: **Add-ons → Cards View Delete Button → … → Options**):
  - Row 1 — right of the date (default)
  - Row 2 — end of the subject line
  - Row 3 — bottom of the card
- Changes apply immediately; disabling the add-on removes all buttons without a restart
- English and German UI

## Requirements

- **Thunderbird 115 or later** (tested on TB 148)
- Cards View enabled (View → Layout → Cards View)

## Installation

> ⚠️ This extension uses Thunderbird's Experiment API, which requires one configuration change before installing.

### Step 1 — Enable Experiment API

1. In Thunderbird, open a new tab and type `about:config` in the address bar
2. Search for `extensions.experiments.enabled`
3. Double-click to set it to **`true`**

### Step 2 — Install the extension

1. Download the latest `cards-delete-btn.xpi` from [Releases](../../releases)
2. In Thunderbird: **Tools → Add-ons and Themes** (or `Ctrl+Shift+A`)
3. Click the gear icon ⚙️ → **Install Add-on From File...**
4. Select the downloaded `.xpi` file
5. Confirm the installation warning (the extension needs elevated privileges to modify Thunderbird's UI)
6. Restart Thunderbird

The trash button will appear on all cards automatically.

## ⚠️ Compatibility warning

This extension accesses Thunderbird's internal APIs (`gDBView`, `ExtensionSupport`) which are not part of the stable WebExtension API. This means:

- It **may break after a Thunderbird update**
- If the icon stops appearing after an update, check the [Issues](../../issues) page or open a new one

## How it works

An Experiment API (`api/parent.js`) watches every Thunderbird main window, finds the `about:3pane` document and adds a button to each `[is='thread-card']` element (a `MutationObserver` covers cards created while scrolling). On click it reads the card's row index, gets the message header from `gDBView` and calls `folder.deleteMessages()` with undo enabled. When the add-on is disabled, updated or removed, all buttons, styles and observers are removed again.

The position setting is stored with `browser.storage.local`; the background script forwards changes to the Experiment API.

## Building from source

Requires Python 3:

```
git clone https://github.com/abtecgh/cards-delete-btn
cd cards-delete-btn
python build.py
```

This creates `cards-delete-btn-v<version>.xpi`.

## License

MIT — do whatever you want with it.

## Contributing

Pull requests welcome. The main area that needs work is making the delete more robust when `gDBView` is not available (e.g. during folder loading).

The trash icon is taken from Thunderbird (`mail/themes/shared/mail/icons/new/compact/trash.svg`, MPL 2.0).
