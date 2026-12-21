# Looproom

A browser-based digital audio workstation, built with React, TypeScript, Vite,
Tailwind CSS and the Web Audio API.

**Status:** milestone 5, projects that save and autosave in the browser, on top
of the arrangement timeline (milestone 4), piano roll (milestone 3), drum
sequencer (milestone 2) and audio engine (milestone 1). See [docs/audio-engine.md](docs/audio-engine.md),
[docs/sequencer.md](docs/sequencer.md), [docs/piano-roll.md](docs/piano-roll.md),
[docs/arrangement.md](docs/arrangement.md), [docs/persistence.md](docs/persistence.md),
[docs/layout.md](docs/layout.md), [docs/instruments.md](docs/instruments.md) and [docs/sound-library.md](docs/sound-library.md).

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
