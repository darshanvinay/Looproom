# Audio engine (milestone 1)

This document explains how the engine in `src/engine` is put together and why.
Read it alongside the code; every module also has a header comment.

## The core problem: two clocks

JavaScript timers (`setTimeout`, `setInterval`, `requestAnimationFrame`) are
imprecise. They routinely fire 5–50 ms late, and much later when the main
thread is busy or the tab is in the background. A drum machine that triggers
sounds from a timer callback audibly drifts and flams.

The Web Audio clock (`AudioContext.currentTime`) is the opposite: it advances
in lockstep with the audio hardware and lets you schedule a sound to start at
an exact sample (`source.start(time)`). But it gives no callbacks.

The engine combines them ("A Tale of Two Clocks", Chris Wilson):

```
every ~25 ms (imprecise JS timer):
    look at audio time `now`
    for every step whose time falls in [now, now + 100 ms):
        schedule its sounds with source.start(exactStepTime)
```

The timer only decides *when we do the bookkeeping*. The audio thread decides
*when sound happens*, and it is exact. As long as a tick arrives before the
100 ms window of already-scheduled audio runs out, timer jitter is inaudible.

The trade-off is latency for changes: a pattern or tempo edit is heard up to
~100 ms later, because that much audio is already committed. That's normal
for DAWs.

## Architecture

```
               ┌──────────────────────── AudioEngine ─────────────────────────┐
  UI (React) ──►  start/stop, setBpm, setPattern, loadInstrument, volume ...  │
               │                                                              │
               │  Ticker ─tick─► LookaheadScheduler ─onStep(step, time)─┐     │
               │  (worker)       (pure timing logic)                    │     │
               │                                                        ▼     │
               │                             pattern: which instruments hit   │
               │                             metronome: click on this step?   │
               │                                                              │
               │  Audio graph:                                                │
               │    voice ─► Instrument channel gain ─┐                       │
               │    voice ─► Instrument channel gain ─┼─► master gain ─► out  │
               │    click ─► Metronome gain ──────────┘                       │
               │                                                              │
               │  SampleLibrary: url → Promise<AudioBuffer> (fetch + decode)  │
               │  AudioContextManager: create / resume / close / state        │
               └──────────────────────────────────────────────────────────────┘
```

The engine is plain TypeScript and imports nothing from React. React talks to
it only through `src/engine/index.ts`. When the real UI arrives, a Zustand
store can hold UI state (pattern, BPM, volumes) and forward changes to the
engine, but the engine stays the owner of everything audio.

## File structure

```
src/
  engine/
    index.ts                 Public API. UI imports only from here.
    audioEngine.ts           Composition root: wires modules, owns the graph, transport.
    audioContextManager.ts   Creates/resumes/closes the AudioContext, state events.
    sampleLibrary.ts         fetch + decodeAudioData, cache by URL, in-flight dedupe.
    instrument.ts            One sample + a channel GainNode (per-instrument volume).
    voices.ts                Plays one-shot buffers; tracks and disconnects every node.
    metronome.ts             Synthesized click buffers, beat/accent logic.
    scheduler.ts             Lookahead scheduler (pure timing, injected clock + ticker).
    ticker.ts                Ticker interface; Worker-based and setInterval versions.
    tickWorker.ts            The worker that posts a message every 25 ms.
    pattern.ts               Step pattern data type and "who plays on step N".
    playhead.ts              Which scheduled step is audible at a given audio time.
    timing.ts                BPM ↔ seconds math.
    testing/fakes.ts         Hand-written Web Audio fakes for tests.
    *.test.ts                Vitest tests, next to the code they test.
  main.tsx, index.css        Vite/Tailwind entry.
scripts/generate-samples.mjs Synthesizes public/samples/*.wav (no third-party audio).
```

## Important decisions

**Step times come from an anchor, not from accumulation.** The scheduler
computes `anchorTime + (step - anchorStep) * secondsPerStep` instead of doing
`nextTime += secondsPerStep` every step. At 140 BPM a sixteenth is
0.107142857… s, which isn't exact in binary floating point; adding it
thousands of times drifts. Changing tempo re-anchors at the next unscheduled
step, so tempo changes are seamless.

**Stale steps are dropped, not played late.** If the tab freezes for a few
seconds, the next tick would find many steps whose time has already passed.
Calling `start(pastTime)` plays immediately, so they'd all fire at once as a
burst. The scheduler instead jumps to the first future step on the original
grid and counts what it skipped in `droppedSteps`.

**The tick timer runs in a Web Worker.** Browsers throttle main-thread timers
in background tabs to roughly once a second, which is longer than the 100 ms
lookahead and would cause gaps. Worker timers are throttled far less. The
ticker is behind a small interface so tests drive it by hand and there's a
`setInterval` fallback.

**Suspension needs no special handling in the scheduler.** While the context
is suspended or interrupted (autoplay, iOS phone call), `currentTime` stops,
so no new steps enter the window. On resume, scheduling continues where it
left off. The engine calls `resume()` at the start of `start()` and
`previewInstrument()`, which are expected to be called from click handlers.
`start()` also handles `stop()` being pressed while `resume()` is still
pending (a generation counter), so a fast Play/Stop never leaves it playing.

**Every node is cleaned up.** Each hit creates an `AudioBufferSourceNode`
(they are single-use by spec) and a small gain node. `VoiceSet` tracks them,
disconnects both on `ended`, and on `stop()` stops and disconnects everything,
including hits scheduled in the future. `dispose()` tears down instruments,
the metronome, the master bus, the worker and the context. The app's React
`useEffect` cleanup calls `dispose()`; under StrictMode's double mount you can
see the first context reach `closed`.

**Samples are decoded once and shared.** `SampleLibrary` caches the
*promise*, so two instruments asking for the same URL at the same time share
one download. Failures are evicted so a retry works, and errors are wrapped
in `SampleLoadError` with the URL and cause.

**Volume changes are smoothed.** Setting `gain.value` while audio plays
causes a click; `setTargetAtTime` glides over ~10 ms instead.

**The playhead is the audible step, not the scheduled one.** Steps are
scheduled up to ~100 ms early, so the engine records each step's exact audio
time (`PlayheadTracker`) and `engine.playheadStep` returns the step whose time
has most recently passed on the audio clock. The UI polls it once per
animation frame. Added in milestone 2.

**The metronome is just buffers.** Clicks are rendered once into two
`AudioBuffer`s (880 Hz, and 1760 Hz for the bar accent) and played through
the same `VoiceSet` as samples. No per-click oscillator/envelope graph.

## Deliberately not built yet

- **Zustand and IndexedDB.** There's no app state or persistence to manage
  until the real UI exists. `Pattern` is plain serializable data so it can be
  stored and synced later without changes.
- **Arrangement, mixer, collaboration.** (The piano roll arrived in milestone 3, see [piano-roll.md](piano-roll.md).) The extension points are:
  instruments' channel gain → master (a mixer inserts between them); the
  scheduler emits `(step, time)` and the engine decides what plays (a piano
  roll or arrangement becomes another source of events for a step window);
  `Pattern` is data (collaboration syncs data, not audio nodes).
- **Swing, pitch, velocity, sample start offsets.** Easy to add later at
  `Instrument.trigger(time, gain)`.

## Testing

`npm test` runs Vitest in Node. Web Audio is replaced by small hand-written
fakes (`testing/fakes.ts`) and the ticker by a `ManualTicker`, so tests
control time precisely. What's covered:

- tempo math and clamping
- scheduler: window boundaries, no gaps/duplicates under jittery ticks, exact
  grid after an hour of playback at 120 and 140 BPM, tempo changes, stalls,
  frozen clock, stop/restart
- pattern lookup and wrap-around
- sample cache: dedupe, in-flight sharing, error wrapping, retry after failure
- voices: exact start time, cleanup on end and on stop (including future hits)
- engine integration: autoplay resume, pattern and metronome timing, stop
  during pending resume, volume, shared buffers, full dispose

What the tests can't prove is how it *sounds*. Run `npm run dev` and use the
sequencer for that.
