# Deckbar

A Stream Deck plugin that turns your keys into a Windows taskbar. Every open app gets its own key with its real icon. Free and MIT licensed.

- **Press** a key to jump to that app. Press again to step through its windows, or minimize it if it has one.
- **Hold** a key for 0.7 seconds to close the app.
- **Close All Apps** shuts everything down at the end of the day. It asks for a second press first, and skips any apps you list.
- Keys update on their own about twice a second as you open, close and switch programs.
- Apps with several windows show a count. The focused app gets a blue outline.
- **Taskbar Page** flips pages when you have more apps than keys.

Windows 10 or 11 only. Needs Stream Deck 7.1 or newer.

## Install

1. Download [`release/com.deckbar.taskbar.streamDeckPlugin`](release/com.deckbar.taskbar.streamDeckPlugin).
2. Double-click it. Stream Deck installs the plugin.
3. Find **Deckbar** in the actions list. Drag **Taskbar App** onto a key, then copy and paste that key onto as many others as you want. They fill up left to right, top to bottom.
4. Drag **Close All Apps** onto a spare key.

There is no ready-made profile in the box. Stream Deck only accepts profiles exported from its own app, so set up your keys once and export the profile if you want to share it.

## Settings

| Action | Setting | Default |
| --- | --- | --- |
| Taskbar App | Label: app name, window title, or none | App name |
| Taskbar App | If already open: minimize, or do nothing | Minimize |
| Taskbar App | Hold the key to close the app | On |
| Close All Apps | Ask for a second press | On |
| Close All Apps | Keep open (program file names) | `StreamDeck.exe` |
| Taskbar Page | Direction: next or previous | Next |

## How it works

The plugin is a Node.js process (Stream Deck SDK 3) that talks to a small Windows helper, [`DeckbarHelper.cs`](com.deckbar.taskbar.sdPlugin/helper/DeckbarHelper.cs). The helper lists the windows that qualify for a taskbar button, groups them by program, draws each key image, and focuses or closes windows on request.

The helper ships as source. On first run the plugin compiles it with the C# compiler built into Windows (`csc.exe` from .NET Framework 4), which takes about a second. No native modules and nothing to download.

Closing an app sends it the same close request as clicking the X, so apps with unsaved work still show their save prompt.

## Known limits

- Apps running as administrator can be focused but not closed or minimized, unless Stream Deck also runs as administrator.
- Only windows on the current virtual desktop are shown.
- Keys follow the order apps were opened in, not the order of your real taskbar. Windows does not expose that order.

## Build from source

```bash
npm install
npm test          # unit tests plus an end-to-end run against a fake Stream Deck
npm run pack      # writes release/com.deckbar.taskbar.streamDeckPlugin
```

For live development on Windows, link the plugin folder with `npx streamdeck link com.deckbar.taskbar.sdPlugin` and run `npm run watch`.
