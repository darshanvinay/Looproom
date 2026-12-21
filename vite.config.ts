/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // Engine tests use hand-written fakes for Web Audio nodes, so they run in
    // plain Node. No jsdom needed: there is no DOM in the engine.
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
