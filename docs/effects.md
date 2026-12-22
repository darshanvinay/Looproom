# Effects

Each mixer channel, and the Master, has a chain of up to eight effects before its
fader. See [mixer.md](mixer.md) for the rest of the channel.

```
channel input ─► entrance ─► slot ─► slot ─► ... ─► fader

slot:  input ─► entry ─► effect ─► wet ─┐
            └─► around ─────────────────┴─► output
```

## How it works

- **An effect is plain data** in the project: `{ id, type, enabled, settings }`. The
  table in `effectConfig.ts` says which settings each type has and their ranges.
  Validation, clamping and the knobs all read it.
- **Settings glide** on nodes that are already there.
- **Turning one off** crossfades to the way around it, then unplugs it, so it takes
  no processing time.
- **Adding, deleting and moving** silences that channel for about 40 ms while it's
  rewired. Dragging an effect moves it only on release, so this happens once.
- **New nodes warm up unheard** (`WARM_UP_MS`). An oversampling shaper gives out
  nothing for its first milliseconds and then starts mid-wave. Fading it in at once
  was a loud click in Chrome, which the tests can't show.
- **Sound also fades into them.** A delay or reverb that heard the sound jump would
  play the jump back later, as a click.
- **Stop lets echoes and reverb ring out.** Stop again cuts them off
  (`silenceEffects`), by replacing the nodes that hold them. An effect that was
  turned off forgets them too.

## EQ

Low cut, low shelf, three bells, high shelf, high cut. A cut at the end of its range
is off: its filter becomes one that changes nothing, so the nodes stay the same.
`filters.ts` has the browser's filter formulas, for drawing the curve. A test
compares the curve with rendered audio.

## Distortion

Soft, tape (uneven, so it adds even harmonics) or hard. It runs at four times the
sample rate, so the harmonics it adds don't fold back out of key. That delays the
sound slightly, so the dry side goes through a shaper that changes nothing and
stays in time. Half of the drive, in dB, is taken back from the level.

## Compressor

It runs in an AudioWorklet. The browser's own `DynamicsCompressorNode` delays the
sound by 6 ms (measured in Chromium), so compressed drums would lag behind the rest,
and it raises the level by an amount that can't be known when the knee is soft.
Ours adds no delay, treats both sides alike, and changes the level only by Output.

The arithmetic is in `compressorCore.ts`, which tests run as it is. `worklets.ts`
loads the worklet when the engine starts. If that fails, sound passes unchanged and
the reason is in the console.

## Delay

The time is a note length that follows the tempo, or free. Moving the time of
echoes that sound would bend their pitch, so a new time, tempo or ping-pong setting
gets new delay lines, and the old ones fade out. Each echo passes the low and high
cut again. Feedback stops at 95%.

## Reverb

`room.ts` works out how a room answers a clap: a few reflections, then noise that
dies away, the high notes first. A `ConvolverNode` applies it to the sound. The
result is scaled by energy, so a bigger room isn't louder. A new room is worked out
80 ms after the knob rests.

For delay and reverb, the sound itself stays at full level up to a mix of 50%, and is
gone at 100%.

## Processing time

Part of one core per effect, in stereo, measured in the Claude app's built-in browser (Chromium) on an M4 Mac:

| Reverb, 1.8 s | Reverb, 6 s | Distortion | Compressor | EQ | Delay |
| --- | --- | --- | --- | --- | --- |
| 2.0% | 5.9% | 1.2% | 0.35% | 0.35% | 0.2% |

16 channels with all five played without dropouts. About 30 channels with four or
five each didn't. Sharing one reverb between channels needs send channels.

## Adding an effect

1. Its settings in `EFFECTS`.
2. A class that implements `Effect`, and a case in `createEffect` in `effectSlot.ts`.
3. Its name in `effectControls.ts` and its controls in `EffectPanel.tsx`.
4. A test in `effects.audio.test.ts` that it changes the sound as it should.

Saving, undo, reordering and bypass then work. An older version of the app refuses a
project with an effect it doesn't know, rather than losing it.

## Files

```
src/engine/mixer/effects/
  effectConfig.ts   Types, settings and ranges (pure)
  filters.ts        Filter settings and what they do to each frequency (pure)
  effectChain.ts    Order and rewiring
  effectSlot.ts     One place in the chain, with bypass
  crossfade.ts      Replacing a node while it sounds
  smoothParam.ts, filterStage.ts
  eq.ts, distortion.ts, delay.ts, reverb.ts, room.ts
  compressor.ts, compressorCore.ts, compressorWorklet.ts, worklets.ts
src/mixer/
  EffectList.tsx    The chain
  EffectPanel.tsx   Controls of the selected effect
  EqGraph.tsx       The EQ's curve and points
  CompressorGraph.tsx  The compressor's curve and how much it's doing
  effectControls.ts Names, units and knob positions (pure)
```
