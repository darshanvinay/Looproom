# Project persistence (milestone 5)

Projects are kept in the browser's local storage.

## Behaviour

- **Autosave** writes the working copy 500 ms after the last change, and at
  once when the page is hidden or closed. A refresh restores it.
- **Save** keeps a separate snapshot. **Load** goes back to it, after asking if
  that would discard changes. There is one snapshot; saving replaces it.
- **On startup** the app opens the autosave, else the snapshot, else a new
  project. Unreadable data never stops it from opening: the user gets a notice,
  and an unreadable autosave is copied to the `recovery` slot before anything
  overwrites it.
- If storage is full or blocked, the app keeps working and says that saving failed.

## Layers

```
useProjectPersistence   React: autosave timing, Save / Load, messages
        │
projectStorage          load, save, restore on startup; fallbacks
        │        └───── projectDocument   ProjectState <-> versioned JSON, validation (pure)
        │
ProjectStore            read(slot) / write(slot, text)
        └── createLocalProjectStore       the only code that touches localStorage
```

All in `src/project/persistence/`. `App` creates the store and restores the
project; `Workspace` receives both.

## Saved format

`ProjectDocument` is separate from `ProjectState`. It holds BPM, instrument and
melody volumes, the pattern library, and the arrangement's tracks, clips and
loop. `view` holds the open patterns, cursor, snap and zoom. Selections aren't
saved.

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

- One project, in one browser. Named projects would need a project id in the store.
- Two open tabs share the autosave; the last one edited wins.
