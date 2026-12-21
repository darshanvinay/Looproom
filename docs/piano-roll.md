# Piano roll (milestone 3)

A piano roll for drawing a looping melody that plays in sync with the drum
sequencer: a labelled keyboard (C2 to C6), a grid of bars, beats and
sixteenths, note drawing/moving/resizing/deleting, a velocity lane and a
playhead.

## How pitched audio is made

By the melody's instrument, a synth preset or a sample. See
[instruments.md](instruments.md).

## How it syncs with the drums

The melody is a `MelodyClip`: `{ length, notes: { id, pitch, start, duration, velocity }[] }`,
with time in steps (sixteenths), MIDI pitch, and velocity 1..127. Plain data,
like `Pattern`.

There is still one `LookaheadScheduler`. For every step it emits, the engine
asks the drum pattern which instruments hit and asks the clip which notes
start (`notesAtStep`), then schedules both at the step's exact audio time.
Notes off the grid get `time + offset * secondsPerStep`. So drums and melody
share one clock, one Play/Stop, one tempo and one start time.

Each source wraps the absolute step to its own length: the 1-bar drum
pattern repeats inside a 2- or 4-bar melody and stays on the beat.

## Engine API added

| Call                          | Purpose                                          |
| ----------------------------- | ------------------------------------------------ |
| `setMelody(clip)`             | Replace the clip; applies from the next step.    |
| `setMelodyInstrument(config)` | What plays the clip, volume included.            |
| `previewNote(pitch, velocity?, seconds?)` | Audition a note now; unlocks audio.   |
| `playheadPosition`            | Audible step plus fraction (e.g. 17.5), unwrapped, or null. |

The engine still imports nothing from React.

## Files

```
src/engine/
  pitch.ts            midiToFrequency, noteName ("C#4"), isBlackKey
  melody.ts           Note / MelodyClip types, notesAtStep
src/pianoRoll/
  pianoRollState.ts   Pure reducer: add/move/resize/velocity/delete/select/clear/length/instrument
  geometry.ts         Pixel <-> step/pitch/velocity math
  usePianoRollEngine.ts  Engine sync + playhead line (rAF, direct DOM)
  Keyboard.tsx        Labelled keys; a key sounds while it's pressed
  InstrumentPanel.tsx The melody's sound and its settings
  PianoRoll.tsx       Ruler, grid, notes, velocity lane, controls
```

## Editing

The tools, shared with the playlist, are described in [editing.md](editing.md).

- **Pencil**, the usual tool: click empty grid to add a note with the last-used
  length, or drag right to draw its length.
- Drag a note to move it in pitch and time (each new pitch is heard), or its right
  edge to resize it. Selected notes move and resize together.
- Shift-click adds a note to the selection or removes it.
- Double-click or right-click deletes a note.
- Arrow keys nudge the selected notes; with Shift, up and down move an octave.
- Velocity lane: drag on a note's column. Other selected notes change by as much.
  The Velocity slider sets them all to one value. Note colour also shows velocity.
- **Snap** goes from 1/4 to 1/32, with triplets. Notes are stored on a grid of 24
  parts per sixteenth, which fits all of those exactly enough not to drift.

## Decisions

- **State lives in the project reducer** since milestone 4 (see
  [arrangement.md](arrangement.md)); `pianoRollReducer` itself is unchanged.
- **The piano roll is a sibling of the sequencer, not inside it.** Transport
  (Play/Stop/BPM/Space) is in the toolbar; all of them talk to the same engine.
  The piano roll reads the playhead straight from the engine every frame, so
  it needed no change to sequencer components or tests.
- **The playhead line bypasses React.** It glides continuously, so it's moved
  with `style.transform` in a rAF loop instead of re-rendering the grid.
- **Note ids are created outside the reducer** (`newNoteId`) so the reducer
  stays pure and the drag that created a note can keep resizing it.
