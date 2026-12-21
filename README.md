# Looproom

A browser-based digital audio workstation, built with React, TypeScript, Vite,
Tailwind CSS and the Web Audio API.

**Status:** milestone 4, a multitrack arrangement timeline for turning drum
patterns (milestone 2) and piano roll melodies (milestone 3) into songs, on top
of the milestone 1 audio engine. See [docs/audio-engine.md](docs/audio-engine.md),
[docs/sequencer.md](docs/sequencer.md), [docs/piano-roll.md](docs/piano-roll.md)
and [docs/arrangement.md](docs/arrangement.md).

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
