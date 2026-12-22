# Effects

Each mixer channel, and the Master, has a chain of up to eight effects before its
fader. See [mixer.md](mixer.md) for the rest of the channel.

```
channel input ─► slot ─► slot ─► ... ─► fader

slot:  input ─► effect ─► wet ─┐
            └─► around ────────┴─► output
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
  eq.ts, distortion.ts
src/mixer/
  EffectList.tsx    The chain
  EffectPanel.tsx   Controls of the selected effect
  EqGraph.tsx       The EQ's curve and points
  effectControls.ts Names, units and knob positions (pure)
```
