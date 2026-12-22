# App layout

One screen, modelled on FL Studio: the playlist is always there, and one editor
at a time opens under it.

```
Toolbar      File/Edit/Help · project name · PAT/SONG · Play · Stop · tempo · position ·
             metronome · current pattern ·············· window tabs
Browser │ Playlist (Arrangement)
        ├──────────────────────────────────────────────
        │ EditorWindow: piano roll, channel rack or mixer
Hint bar     what the open window does · save status
```

## Rules

- **The app opens on the playlist**, set to play the song.
- **Clicking a clip opens its pattern**: a melody in the piano roll, a beat in
  the channel rack. Dragging a clip only moves it.
- **Windows never interrupt playback.** While stopped, opening the piano roll or
  channel rack picks PAT and closing it picks SONG. While playing, only the
  PAT/SONG buttons change what plays, and that stops playback.
- **Shortcuts go to the part of the screen used last** (`activePane` in
  `Workspace`), because clips and notes can both be selected. See
  [editing.md](editing.md).
- **A playhead shows only where its own material is playing**: on the playlist
  in song mode, in the piano roll and channel rack in pattern mode.
- **The mixer has no state of its own.** Drum strips are the channel rack's
  volumes; track strips are the arrangement's mix, which the engine applies in
  song mode only.

## Files

```
src/project/
  Workspace.tsx       Owns the project, transport, playback mode and windows
  Toolbar.tsx         Everything in the top bar
  TempoField.tsx      BPM box
  Browser.tsx         Patterns and sounds; drag a pattern to its track
  ImportedSounds.tsx  The user's own sounds, see sound-library.md
  ProjectDialogs.tsx  Questions the File menu asks, see persistence.md
  EditorWindow.tsx    Frame around an editor: title, tools, expand, close
src/mixer/Mixer.tsx   Volume strips
src/ui/               Knob, Menu, Dialog, MuteLight, SoundPanel, icons, shared classes
src/index.css         The palette and fonts, as Tailwind theme tokens
```

Use the theme's names (`bg-panel`, `text-quiet`, `bg-go`) rather than raw
colours, so the look can be changed in one place.

## Not built yet

Changing a drum's sound, and in the mixer: level meters, master volume and per-drum mute.
