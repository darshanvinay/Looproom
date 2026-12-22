# Projects and persistence

Projects are kept in the browser's local storage. Each has its own id, name,
autosave and last save.

## Behaviour

- **Autosave** writes the open project's working copy 500 ms after the last
  change, and at once when the page is hidden or closed. A refresh restores it.
- **Save** keeps a separate version. The first save asks for a name. **Go back
  to last save** drops the changes since.
- **Save as** continues in a new project; the first one goes back to its own last
  save. **Duplicate** does too, but the first keeps its unsaved changes.
- **New** and **Open** ask Save, Don't save or Cancel if there are unsaved
  changes. Zoom, cursor and selection don't count as changes.
- **Discarded work** is kept as one recovery copy per project, offered under
  File, Open project. Of projects that were never saved, only the last one
  discarded is kept.
- **A new project** isn't stored until it's edited, saved or renamed.
- **On startup** the app opens the project this tab had open, else the one opened
  last in any tab, else a new one. Unreadable data never stops it from opening.
- **Two tabs** on one project: the second one is warned. The last edit wins.
- If storage is full or blocked, the app keeps working, says that saving failed,
  and asks before the page is closed.
- **Deleting an imported sound** names the other projects that use it.

## Layers

```
useProjectPersistence   React: autosave timing, File commands, messages
        │        └───── ProjectDialogs    asks for a name, a project, or save / don't save
        │
projectLibrary          create, open, discard, recover, import the old single project
        │        └───── projectDocument   ProjectState <-> versioned JSON, validation (pure)
        │
ProjectStore            list, read and write by project id and slot
        └── createLocalProjectStore       the only code that touches localStorage

useOpenElsewhere        a browser lock per project, to notice a second tab
```

All in `src/project/persistence/`, except the dialogs. `App` creates the store
and opens the last project. Every project opened gets a new `Workspace` (by React
key), so no state, waiting autosave included, can reach another project. Save as
and Duplicate only change the identity, and stay in the same workspace.

## Storage keys

```
looproom:projects:<id>:info       name and dates
looproom:projects:<id>:autosave   working copy; absent right after a save
looproom:projects:<id>:saved      last save
looproom:projects:<id>:recovery   discarded or unreadable work
looproom:last-project             also in sessionStorage, per tab
looproom:project:<slot>           the single project of older versions
```

The old keys are imported once, as "My project", and never changed.

## Saved format

`ProjectDocument` is separate from `ProjectState`. It holds BPM, drum
volumes, the pattern library with each melody's instrument, and the arrangement's tracks, clips and
loop, and the mixer. `view` holds the open patterns, cursor, snap and zoom. Selections aren't
saved.

Imported sounds are saved as `asset:<id>` addresses, never as audio. A project
whose sound is missing still opens; that melody is marked and stays silent.

Version 2 (instruments) replaced version 1, where one `melodyVolume` applied to
every melody. Version 1 projects are upgraded on load. An older version of the
app can't read a version 2 project.

Version 3 (editing tools) added clip offsets, muted clips and notes, and notes
between the sixteenths. All are left out when not used, so version 2 projects
need no changes on load.

Version 4 (mixer) moved volume and solo from the track to a mixer channel. Older
projects get a channel per track. It also holds effects and sends. A
project with an effect this version doesn't know is refused, because opening it
without that effect would lose it at the next autosave.

Version 5 (more instruments) added synth settings that are left out when not
used, so version 4 projects need no changes on load.

Each pattern is stored once. On load, the open patterns are shared by reference
with the editors, which `projectReducer` relies on.

Validation is all or nothing for the music and lenient for `view`. It must
accept anything the reducers can produce; a randomized test in
`projectDocument.test.ts` checks that. If you relax a reducer's limits, relax
the validation too.

To change the format, raise `PROJECT_VERSION` and upgrade older documents in
`readDocument` before they are read.

## Adding cloud storage

Implement `ProjectStore` and pass it in from `App`. The interface is already
async. A network store will also need to keep overlapping writes in order and
handle a page that closes mid-write, which local storage doesn't have to.

## Limits

- Projects stay in one browser. There is no export to a file, which would also
  have to pack the imported sounds.
- Projects can't be deleted yet.
