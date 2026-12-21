# Step sequencer (milestone 2)

A 16-step drum sequencer with four rows (Kick, Snare, Hi-hat, 808), Play/Stop,
BPM, per-instrument volume, sample preview and a playhead.

## How it talks to the engine

The UI uses only the public API in `src/engine/index.ts`:

| UI action              | Engine call                                  |
| ---------------------- | -------------------------------------------- |
| App mounts / unmounts  | `new AudioEngine()`, `loadInstrument()` ×4 / `dispose()` |
| Click a cell, Clear    | `setPattern(newPattern)`                     |
| Play / Stop / Space    | `start()` / `stop()`                         |
| BPM field              | `setBpm()`                                   |
| Volume slider          | `setInstrumentVolume()`                      |
| Preview button         | `previewInstrument()`                        |
| Playhead highlight     | reads `playheadStep` once per animation frame |

All timing stays in the engine. Components never compute step times.

## Files

```
src/
  App.tsx                         Creates/loads/disposes the engine, renders the sequencer.
  sequencer/
    instruments.ts                The four rows: id, label, sample URL. Step count.
    sequencerState.ts             Pure reducer: pattern, BPM, volumes. No React, no audio.
    useSequencerEngine.ts         Hooks: sync state to the engine, transport, playhead.
    Sequencer.tsx                 Composes state, hooks and components.
    Transport.tsx                 Play, Stop, BPM, Clear.
    TrackRow.tsx                  Preview button, 16 cells, volume slider for one row.
    sequencerState.test.ts        Reducer tests (Node).
    Sequencer.test.tsx            UI tests with a fake engine (jsdom).
```

## Decisions

- **State is a `useReducer`, not Zustand.** One component owns it and passes
  props one level down; there's no cross-tree sharing yet that would justify
  a store. `SequencerState` is plain data, so moving it into Zustand later is
  a mechanical change.
- **Engine sync is one-way, through effects.** The reducer produces new
  state; `useEngineSync` pushes the pattern, BPM and volumes to the engine
  when they change. The UI never reads audio state back except `isPlaying`
  and `playheadStep`.
- **Components take a `SequencerEngine` type** (a `Pick` of `AudioEngine`) so
  tests can render the full sequencer with a plain fake object.
- **BPM input keeps a draft.** Typing "9" on the way to "95" isn't clamped to
  the minimum mid-edit; out-of-range values are clamped on blur or Enter.
- **The 808 row uses id `bass`.** Numeric-looking keys like `"808"` are sorted
  first by JavaScript objects, which would reorder `pattern.tracks`.
