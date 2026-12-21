# Looproom

A browser-based digital audio workstation, built with React, TypeScript, Vite,
Tailwind CSS and the Web Audio API.

**Status:** milestone 3, a piano roll with a built-in synth that plays in sync
with the 16-step drum sequencer (milestone 2), on top of the milestone 1 audio
engine. See [docs/audio-engine.md](docs/audio-engine.md),
[docs/sequencer.md](docs/sequencer.md) and [docs/piano-roll.md](docs/piano-roll.md).

## Getting started

```bash
npm install
npm run dev        # app at http://localhost:5173
npm test           # unit tests (Vitest)
npm run typecheck
npm run build
```

The drum samples in `public/samples` are synthesized by
`npm run generate:samples`, so the repo contains no third-party audio.
