# Instruments

Every melody has its own instrument: a synth preset, or any sample played by
the sampler. Pick one from the list in the piano roll, or drag a sound there
from the browser panel. An audio file dropped there from outside the app is
imported and then used. Holding either over the Piano roll tab opens the window.

There are 104 built-in instruments in 13 groups, all in `presets.ts`. None is a
recording or a copy of another product's sound: the app works them out.

## Settings and players

```
InstrumentConfig (plain data)          NotePlayer (audio nodes)
  in the project, saved     ──────►      Synth | Sampler
  synth:   SynthSettings                 play(pitch, velocity, when, duration)
  sampler: zones, attack, release,       noteOn / noteOff, retime, stopAll
           one-shot
```

`InstrumentPlayer` connects the two: `update(config)` applies new settings to
the next note, or builds another player when the type changes. Sounding notes
keep the settings they started with; effects change at once.

`NoteVoices` is shared by both players. It owns every note after it starts:
envelope, note-off, tempo changes, stopping, and disconnecting nodes at the end.

```
synth:    oscillators (unison, FM) ─┐
          tones ────────────────────┴─► filter ─► envelope ─┐
          noise ──────────────────────────────────┘         │
          drive ─► chorus ─► reverb ◄───────────────────────┘ ─► volume ─► mixer
sampler:  sample at a playback rate ─► envelope ─► volume ─► mixer
```

A synth makes only the nodes its settings name, so a plain sound costs one
oscillator per note. `SYNTH_SHAPE` describes the settings once, for clamping
what is edited and checking what is opened.

## Tones

Oscillators can't imitate a piano or a guitar. Tones do, by working out how the
real thing sounds (`src/engine/tones/`):

| Model | How | Used for |
| --- | --- | --- |
| `string` | Noise going round a loop as long as one wave (Karplus-Strong) | Guitars, harp, basses, sitar, koto |
| `struck` | Pure tones that die away one by one, and a knock | Bells, marimba, kalimba, steel drum |
| `piano` | Overtones that run a little sharp, in two stages of decay | Pianos |
| `held` | A group of players, each with their own vibrato, shaped by formants; loops | Strings, choirs, brass, winds |

`ToneBank` works out one note in every three and shares them between
instruments. The rest are ready in the background within a second; one that is
needed sooner is made on the spot (5 to 60 ms).

A project refers to a tone by its id, so changing a tone changes old projects.
Add a new one instead. A project with an unknown tone isn't opened, so that
saving it can't lose the sound.

## Adding an instrument

1. Add it to its group in `presets.ts`.
2. Run `npm run measure:instruments`, which sets its loudness in `presetGains.ts`.
3. Listen to it. Tests check tuning, loudness and that it ends, not whether it's
   good.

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

- **Loudness is measured, not chosen.** Every instrument's notes are as loud as
  the plain synth's, unless that would make a single note peak too high.
- **808s, some basses and solo leads play one note at a time**, and slide
  between notes that touch.

A recorded piano would be a sampler with many zones.

## Files

```
src/engine/
  instrumentConfig.ts  Settings types, limits, pitch and zone mapping (pure)
  presets.ts           The built-in instruments
  presetGains.ts       Their loudness, written by a script
  shape.ts             Describes settings, for clamping and checking
  tones/               Modelled strings, pianos, bells and groups
  instrumentEffects.ts Drive, chorus and reverb of an instrument
  notePlayer.ts        NotePlayer interface, InstrumentPlayer
  noteVoices.ts        Life of a note, shared
  synth.ts, sampler.ts
  channel.ts           Volume stage
src/sounds/sound.ts    A sound picked or dragged by the user -> InstrumentConfig
src/pianoRoll/InstrumentPanel.tsx
```

## Not built yet

SoundFont files, trimming or looping a sample, more than one zone in the UI.
