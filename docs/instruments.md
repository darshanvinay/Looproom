# Instruments

Every melody has its own instrument: a synth preset, or any sample played by
the sampler. Pick one from the list in the piano roll, or drag a sound there
from the browser panel. An audio file dropped there from outside the app is
imported and then used. Holding either over the Piano roll tab opens the window.

## Settings and players

```
InstrumentConfig (plain data)          NotePlayer (audio nodes)
  in the project, saved     ──────►      Synth | Sampler
  synth:   oscillators, envelope,        play(pitch, velocity, when, duration)
           brightness, resonance         noteOn / noteOff, retime, stopAll
  sampler: zones, attack, release,
           one-shot
```

`InstrumentPlayer` connects the two: `update(config)` applies new settings to
the next note, or builds another player when the type changes. Sounding notes
keep the settings they started with.

`NoteVoices` is shared by both players. It owns every note after it starts:
envelope, note-off, tempo changes, stopping, and disconnecting nodes at the end.

```
synth:    oscillators -> low-pass filter -> envelope ─┐
sampler:  sample at a playback rate ─────-> envelope ─┴─► volume -> mixer channel
```

## Decisions

- **The instrument belongs to the melody, not the track.** What you hear in the
  piano roll is what its clips play. Copying a melody copies its instrument, so
  changing one never changes the other.
- **Pitch is playback rate**, `2^((note - root) / 12)`. Higher notes are also
  shorter. There is no time-stretching.
- **A sampler holds a list of zones**, each with key and velocity ranges, and
  the first that fits plays. The app makes one zone over the whole keyboard;
  multisamples and velocity layers need more zones, not another player.
- **A note follows its length** unless "Always play to the end" is on.
- **No stuck notes:** `stop()` ends held notes, pressing a held key again lets
  go of the first, and a key let go before audio has started plays a short note.
- **An empty melody gets a first note** when a sample is dropped on it: C4, as
  long as the sample, where it was dropped. Without it a drop shows nothing new
  in the grid. A melody with notes only changes its sound.
- **A sound is loaded before it is assigned**, so a damaged file leaves the
  melody as it was.
- **Missing sounds:** the sampler is silent and tries again each time playback
  starts. The app compares the project with the library to mark the melody.
- **Clips removed while playing** keep their player until playback stops, so
  their last notes aren't cut off.

The presets in `presets.ts` are synthesized; none is a recording. A sampled
piano would be a sampler with many zones.

## Files

```
src/engine/
  instrumentConfig.ts  Settings types, limits, pitch and zone mapping (pure)
  presets.ts           Synth presets
  notePlayer.ts        NotePlayer interface, InstrumentPlayer
  noteVoices.ts        Life of a note, shared
  synth.ts, sampler.ts
  channel.ts           Volume stage
src/sounds/sound.ts    A sound picked or dragged by the user -> InstrumentConfig
src/pianoRoll/InstrumentPanel.tsx
```

## Not built yet

SoundFont files, trimming or looping a sample, more than one zone in the UI.
