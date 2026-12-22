# Arrangement (milestone 4)

A multitrack timeline for placing drum patterns and melodies as clips and
playing them as a song.

## Data model

```
Project
├─ patterns          library: { id, name, source: 'drums' | 'melody' | 'audio', content }
├─ openPatternIds    which pattern each editor has open
├─ sequencer         drum editor state (pattern, BPM, instrument volumes)
├─ pianoRoll         melody editor state (clip, selection, volume)
└─ arrangement
   ├─ tracks         { id, name, source, muted, channelId }  one drum, 1+ melody
   ├─ clips          { id, trackId, patternId, start, length, offset?, muted? }
   ├─ loop           { enabled, start, end }
   └─ cursor, snap, barWidth, selectedIds
```

- **All positions are whole steps** (sixteenths), the unit the scheduler
  counts. Nothing on the timeline is stored in seconds, so a tempo change
  can't move a clip off the grid.
- **A clip refers to its pattern by id** and holds no notes. Editing a pattern
  changes every clip that uses it. To vary one, duplicate the pattern.
- **Length is independent of the pattern.** A longer clip repeats the pattern,
  a shorter one cuts it off. Changing a melody's length in the piano roll
  doesn't resize clips already placed.
- **`offset` is the step of the pattern a clip begins at.** Slicing, slipping and
  moving a clip's start only change it, never the pattern. It can be negative:
  patterns repeat both ways, and a recording has silence before its beginning.
- **Clips on one track never overlap.** The reducer refuses such a move; new
  and duplicated clips go to the next free space. To play two melodies at
  once, put them on different tracks: drag one below the last track to give it
  its own, or use + Add track.

Tools, undo and shortcuts are described in [editing.md](editing.md).

`projectReducer` wraps the existing sequencer and piano roll reducers and is
the only place that writes their edits back to the library.

## Playback

There is still one audio clock, one `LookaheadScheduler` and one ticker. The
engine has two playback modes, and `handleStep` branches on them:

- `'pattern'` (PAT in the toolbar): the open beat and melody loop, as before.
- `'song'` (SONG in the toolbar): each scheduler step is mapped to a timeline
  position, and `songEventsAtStep` finds the hits and notes that start there.

```
scheduler step (counts up forever) ──advancePosition──► timeline position
                                       │ start offset, loop wrap, dropped steps
                                       ▼
                   songEventsAtStep(song, position) ──► instruments / synth
```

- **Loop:** when the position crosses the loop's end it wraps to the start. The
  scheduler never restarts, so the wrap is as exact as any other step. Playback
  already past the loop's end carries on, as in most DAWs. Pressing Play with
  the playhead outside the loop starts at the loop's start.
- **End:** the first step at or past the last clip's end is remembered as the
  end time. Once it's audible, the scheduler stops, listeners are told, and
  the last sounds ring out. `stop()` still silences everything at once.
- **Notes** are cut at the end of their clip and of the loop. Playback that
  starts in the middle of a note doesn't sound that note.
- **Tempo:** steps after the lookahead window use the new tempo. Notes already
  held are re-timed (`NoteVoices.retime`) so they still end on their step.
- **Playhead:** the engine records timeline positions in `PlayheadTracker`;
  the view reads `playheadPosition` each frame and keeps no time of its own.
- **Dragging the playhead:** `usePlayheadDrag`, from the bar numbers, or with Select
  from its line over empty space. It snaps to the grid. While the song plays, the
  line follows the pointer and the song jumps once, on release.
- **Scrolling:** the timeline shows at least 100 bars and always 32 after the last
  clip. The scrollbar never hides. A plain mouse wheel scrolls sideways over the
  ruler, and over the tracks when they all fit (`useWheelScroll`).

`buildSong` resolves pattern ids to pattern objects, by reference, before the
song goes to the engine.

## Recordings

A sample dropped on the playlist is a pattern with `source: 'audio'`: a sample
address and its length in seconds. Its clips go on melody tracks.

- **It plays from wherever the song is.** On each step `AudioClipPlayer` is told
  which clips cover that step and makes what sounds match, starting partway in
  if needed. That covers starting mid-song, loops, edits during playback and
  files that finish loading late. A recording that was sliced plays straight
  through the cut.
- **It keeps its own speed.** Changing the tempo doesn't stretch it. A clip's
  length is in steps, so after a tempo change it may cut the end off or leave a
  gap; drag its right edge to fix that.
- **It doesn't repeat.** A clip longer than the recording ends in silence.
- **Nothing is heard in PAT mode**, which plays only the open beat and melody.

## Mixing

Each track plays through a mixer channel, see [mixer.md](mixer.md). A track's own
mute silences its clips and applies only in song mode, so a muted track can
still be heard while editing its pattern.

## Engine API added

| Call                      | Purpose                                              |
| ------------------------- | ---------------------------------------------------- |
| `setPlaybackMode(mode)`   | `'pattern'` or `'song'`. Stops playback on a change. |
| `setSong(song)`           | Replace tracks and clips; applies from the next step.|
| `setLoop(range \| null)`  | Loop range in steps.                                 |
| `start(fromStep?)`        | Start at a timeline position (song mode).            |
| `onPlaybackEnd(listener)` | The song reached its end by itself.                  |

## Files

```
src/engine/song.ts            Song types, step lookup, loop and solo rules (pure)
src/engine/audioClips.ts      Plays recordings
src/project/
  projectState.ts             Project reducer and pattern library
  buildSong.ts                Arrangement -> engine song
  useProjectSync.ts           Pushes the project to the engine
  Workspace.tsx               Owns the project and the windows, see layout.md
src/arrangement/
  arrangementState.ts         Tracks, clips, loop reducer (pure)
  geometry.ts                 Layout, snapping and zoom math (pure)
  useArrangementEngine.ts     Playhead drawing, view following, position readout
  usePlayheadDrag.ts          Moving the playhead with the pointer
  useWheelScroll.ts           Mouse wheel along the timeline
  useClipCommands.ts          Duplicate, delete, move, loop selection
  RecordingPreview.tsx        Waveform in a clip
  SoundDropMarker.tsx         Where a dragged sound would start
  patternDrag.ts              Data type for dragging patterns to a track
  Arrangement.tsx             Tools, timeline layout
  TimelineRuler.tsx           Loop lane and bar numbers
  useTimelineTools.ts         What the pointer does with each tool
  ToolOverlayView.tsx         Selection box and slice line
  TrackHeader.tsx, TrackLane.tsx, ClipView.tsx
  NewTrackRow.tsx             Drop space under the last track
```

## Tracks and sounds

A sound belongs to a melody, not to a track, so a melody sounds the same in the
piano roll and wherever its clips are. For each melody track, matched by id in
`setSong`, the engine keeps one player per instrument its clips
use. A separate player handles pattern mode and previews, so a muted track can
still be heard while it's edited. See [instruments.md](instruments.md).

There is exactly one drum track, because the drum sounds exist only once.

A new kind of track needs a `TrackSource` value, a playback branch in the
engine and a `LibraryPattern` variant with its editor.

## Not built yet

Renaming or deleting patterns, a second drum track, and renaming or reordering tracks.
