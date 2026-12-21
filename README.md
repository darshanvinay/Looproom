# Looproom

A browser-based digital audio workstation, built with React, TypeScript, Vite,
Tailwind CSS and the Web Audio API.

**Status:** milestone 2, a 16-step drum sequencer (Kick, Snare, Hi-hat, 808)
on top of the milestone 1 audio engine. See [docs/audio-engine.md](docs/audio-engine.md)
and [docs/sequencer.md](docs/sequencer.md).

## Getting started

```bash
npm install
npm run dev        # sequencer at http://localhost:5173
npm test           # unit tests (Vitest)
npm run typecheck
npm run build
```

The drum samples in `public/samples` are synthesized by
`npm run generate:samples`, so the repo contains no third-party audio.
