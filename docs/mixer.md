# Mixer

Every sound goes through one mixer channel, then the Master.

```
drum sounds, melodies, recordings ─► SourceOutput ─► channel ─► Master ─► speakers
                                     (track mute)
metronome, sounds being tried ──────────────────────────────────────────► speakers

channel:  input (stereo) ─► effects ─► fader ─► pan ─► gate (mute, solo) ─► Master
                                                    │    └► meter, only while the mixer is open
                                                    └► send levels ─► send channels ─► Master
```

## Rules

- **Each track gets a channel** when it's added, and loses it when it's removed,
  unless something else plays through it. More channels can be added.
- **A melody or drum sound can have a channel of its own.** It then leaves its
  track's channel, so nothing plays twice. Recordings follow their track.
- **Deleting a channel** sends its tracks to the Master, and its melodies and
  drum sounds back to where their track goes.
- **The mixer is heard in PAT and SONG mode.** The open melody isn't on a track in
  PAT mode, so `openMelodyChannel` picks: its own channel, else that of the first
  track it's placed on, else the first melody track's.
- **There are two mutes.** The playlist's silences a track's clips, in SONG mode
  only. The mixer's silences a channel. Mute wins over solo.
- **The metronome and previews from the browser skip the mixer.** Piano keys and
  drum names go through it.

## Sends

A send channel holds an effect that several channels share, such as one reverb.
Each channel has an amount for each send, taken after its fader and pan.

- **There are no loops,** because the data can't describe one: channels feed sends
  and the Master, and sends feed only the Master. Tracks can't play through a send.
- **A new send starts with a reverb or delay at 100% mix.** The sound itself already
  goes from its channel to the Master, so sending it too would double it.
- **An amount of zero is no connection.**
- **Solo:** a soloed channel is heard with what it sends, but not with what others
  send to the same place. A soloed send is heard with everything sent to it, but
  without the channels themselves. Mute closes everything a channel feeds. All of
  this is `openPaths` in `mixerConfig.ts`.
- **A deleted channel or send fades out** before it's disconnected.

## Decisions

- **One way to reroute.** Anything that can move is connected by a `Patch`, which
  has one cable and lets go of the old place first. Plain `connect()` adds a
  connection, which would double the sound.
- **The engine compares, the app only describes.** `setMixer(config)` matches
  channels by id and touches what changed, so undo and opening a project need
  nothing special. `applyRouting` then plugs in every source; it is safe to call at
  any time.
- **An unknown channel means the Master**, so a mistake is heard, not silent.
- **Channel inputs are forced to stereo.** `StereoPannerNode` makes a mono sound
  3 dB quieter at the centre but leaves a stereo one alone.
- **Meters draw on the DOM** once per frame and their nodes exist only while the
  mixer is open.
- **Volume is stored as linear gain**, up to 2 (+6 dB). The fader's curve is only
  in `decibels.ts`.
- **No limiter on the Master.** Its light shows when the output clips.

## Testing

`mixer.audio.test.ts` renders real audio with `node-web-audio-api`, which is only
used by tests. The other tests use the fakes and check connections.

## Files

```
src/engine/mixer/
  mixerConfig.ts    Settings the engine needs, and which connections are open (pure)
  mixer.ts          Channel strips by id, and the Master
  channelStrip.ts   The nodes of one channel
  sendLevel.ts      How much of a channel goes to a send
  sourceOutput.ts   Where one sound leaves its track
  patch.ts          A cable that can be moved
  meter.ts          Peak levels
  effects/          See effects.md
src/mixer/
  mixerState.ts     Channels with names and colours, reducer (pure)
  routing.ts        What plays through which channel (pure)
  decibels.ts       Fader curve and texts (pure)
  Mixer.tsx, ChannelPanel.tsx, SendAmounts.tsx, LevelMeter.tsx
  ChannelSelect.tsx The drop-down in the piano roll and channel rack
```

`projectReducer` handles what touches more than the mixer: the `route` action,
channels of added and removed tracks, and deleting a channel.

## Not built yet

Group channels (channels that feed other channels), automation and sidechain
compression.
