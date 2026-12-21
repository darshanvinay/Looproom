# Undo, commands, shortcuts and clipboard

```
drags, dials ───┐
shortcuts ──┐   │
menus ──────┴─► commands ─► history ─► projectReducer ─► project ─► engine, autosave
```

## Undo

`historyReducer` wraps `projectReducer` and keeps the project as it was before
each edit. Projects share what didn't change, so this is cheap, and a new kind
of edit needs no undo code: only a name in `editLabels.ts`.

- **Undoable:** patterns, notes, instruments, clips, tracks and their mix, loop,
  tempo and drum volumes. **Not:** selection, zoom, cursor, snap and open patterns.
- **A drag is one step.** `useProjectHistory` groups every edit between pressing
  and releasing the pointer, for clips, notes, sliders and dials alike. Components
  just dispatch.
- **Edits that belong together** are sent as one array: `dispatch([a, b], 'add sound')`.
- **Typing a tempo**, or arrow keys on a slider, makes one step while the changes
  come less than a second apart.
- **Escape or Undo during a drag** restores what was there before it, and the rest
  of that drag is ignored.
- **An undo that changes a melody or beat that isn't open** opens it.
- 200 steps are kept. Another project starts with none.

## Commands

`Workspace` builds one list of commands. The keyboard, the Edit menu and Help
all read it. To add a shortcut, add a command; never add a key listener.

- Shortcuts are text, such as `mod+shift+z`. `mod` is Cmd on a Mac, Ctrl elsewhere.
- `pane` limits a command to the part of the screen used last (`activePane`).
- Nothing runs while the user types in a text field. Sliders keep their arrow
  keys, drop-downs their plain keys, and buttons Space.
- A shortcut that has nothing to do is still kept from the browser, which would
  open its own Save or Bookmark window.
- An open menu or dialog takes its keys first. Those, and Enter on a focused clip
  or field, are the only other key handlers.

## Clipboard

One clipboard holds notes or clips, marked by `kind`. It lives in `App`, above the
open project, so it can carry clips from one project to another.

- **Notes** keep pitch, length, velocity and timing, counted from the beat the
  first one is in. They go to the orange marker on the piano roll's ruler. Copying
  puts it after the notes, cutting where they were, and pasting moves it along.
  Click the ruler to move it.
- **A melody grows** to 2, 4 or 8 bars for pasted notes. If that isn't enough,
  nothing is pasted. Notes are never squeezed in.
- **Clips** go to the playlist's cursor, on the tracks they came from. If anything
  is in the way, the whole group moves on to the next place it fits.
- **In another project**, clips bring their patterns, unless the same one is
  there already, and tracks are added if there are too few.

## Files

```
src/history/
  history.ts            Undo and redo (pure)
  editLabels.ts         Names of steps, and which quick edits join
  useProjectHistory.ts  The project as React state, grouping by pointer
src/clipboard/
  clipboard.ts          What is kept, and the edits that put it back (pure)
  clipboardCommands.ts  Copy, Cut, Paste, Duplicate notes, Select all
src/commands/
  shortcuts.ts          Matching and writing shortcuts (pure)
  commands.ts           The Command type, menu items, the Help list
  useShortcuts.ts       The one key listener
```
