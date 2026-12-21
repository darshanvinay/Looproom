# Looproom

A browser-based digital audio workstation, built with React, TypeScript, Vite,
Tailwind CSS and the Web Audio API.

**Status:** milestone 1, the audio engine. See [docs/audio-engine.md](docs/audio-engine.md)
for the architecture and the reasoning behind it.

## Getting started

```bash
npm install
npm run dev        # test bench at http://localhost:5173
npm test           # unit tests (Vitest)
npm run typecheck
npm run build
```

The demo samples in `public/samples` are synthesized by
`npm run generate:samples`, so the repo contains no third-party audio.
