# Piano roll (milestone 3)

A piano roll for drawing a looping melody that plays in sync with the drum
sequencer: a labelled keyboard (C2 to C6), a grid of bars, beats and
sixteenths, note drawing/moving/resizing/deleting, a velocity lane and a
playhead.

## How pitched audio is made

`src/engine/synth.ts` is a small polyphonic subtractive synth. No samples.
One voice per note:

```
OscillatorNode (sawtooth) -> BiquadFilter (low-pass) -> GainNode (envelope)
    -> synth channel GainNode (volume) -> master bus
```

- **Pitch:** `midiToFrequency(p) = 440 * 2^((p - 69) / 12)` (`pitch.ts`).
- **Envelope:** 5 ms attack, decay to 60 % sustain (~150 ms), ~120 ms release
  after note-off. All automation is set on the audio clock when the note is
  scheduled.
- **Velocity:** squared to gain (`velocityToGain`), and it opens the filter,
  so soft notes are quieter and darker.
- **Cleanup:** the oscillator is stopped after the release; on `ended` all
  three nodes are disconnected. `stop()` fades every voice (15 ms, no click)
  and stops it, including notes scheduled in the future.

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
| `setMelodyVolume(v)` / `getMelodyVolume()` | Synth channel volume.               |
| `previewNote(pitch, velocity?, seconds?)` | Audition a note now; unlocks audio.   |
| `playheadPosition`            | Audible step plus fraction (e.g. 17.5), unwrapped, or null. |

The engine still imports nothing from React.

## Files

```
src/engine/
  pitch.ts            midiToFrequency, noteName ("C#4"), isBlackKey
  melody.ts           Note / MelodyClip types, notesAtStep
  synth.ts            Synth voices, envelope, velocity mapping
src/pianoRoll/
  pianoRollState.ts   Pure reducer: add/move/resize/velocity/delete/select/clear/length/volume
  geometry.ts         Pixel <-> step/pitch/velocity math
  usePianoRollEngine.ts  Engine sync + playhead line (rAF, direct DOM)
  Keyboard.tsx        Labelled keys; click to audition
  PianoRoll.tsx       Ruler, grid, notes, velocity lane, controls
```

## Editing

- Click empty grid: add a note with the last-used length. Drag right while
  holding to draw its length.
- Drag a note: move in pitch and time (auditions each new pitch).
- Drag the right edge (8 px): resize. Minimum one step, never past the loop end.
- Shift-click notes to add them to (or remove them from) the selection.
  Then drag the right edge of any selected note: every selected note grows
  or shrinks by the same number of steps. Dragging a selected note's body
  moves the whole group together. A plain click on one note collapses the
  selection to it; Escape deselects. Shift-click on empty grid draws nothing.
- Double-click, right-click, or select + Delete/Backspace: delete (Delete
  removes every selected note).
- Velocity lane: click/drag on a note's column; or the Velocity slider, which
  sets every selected note. Note colour also shows velocity.

## Decisions

- **State lives in the project reducer** since milestone 4 (see
  [arrangement.md](arrangement.md)); `pianoRollReducer` itself is unchanged.
- **The piano roll is a sibling of the sequencer, not inside it.** Transport
  (Play/Stop/BPM/Space) is in the toolbar; all of them talk to the same engine.
  The piano roll reads the playhead straight from the engine every frame, so
  it needed no change to sequencer components or tests.
- **The playhead line bypasses React.** It glides continuously, so it's moved
  with `style.transform` in a rAF loop instead of re-rendering the grid.
- **Integer steps in the UI, numbers in the engine.** The reducer snaps to the
  sixteenth grid; the engine and `notesAtStep` already handle fractional
  starts and durations for a future finer grid.
- **Note ids are created outside the reducer** (`newNoteId`) so the reducer
  stays pure and the drag that created a note can keep resizing it.

## Not built yet

Multiple melody tracks, box/marquee selection, copy/paste, snap settings,
synth presets, persistence.
