// Generates the small drum samples in public/samples used by the sequencer,
// so the repo needs no third-party audio. Run: npm run generate:samples
import { mkdirSync, writeFileSync } from 'node:fs';

const SAMPLE_RATE = 44100;

function render(seconds, fn) {
  const out = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  for (let i = 0; i < out.length; i++) out[i] = fn(i / SAMPLE_RATE);
  return out;
}

// Deterministic noise so the generated files are reproducible.
let seed = 1;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

const kick = render(0.5, (t) => {
  // Pitch drops from 150 Hz to 50 Hz; phase is the integral of that frequency.
  const phase = 2 * Math.PI * (50 * t + (100 / 30) * (1 - Math.exp(-t * 30)));
  return Math.sin(phase) * Math.exp(-t * 7) * 0.9;
});

const snare = render(0.25, (t) => {
  const tone = Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 25);
  return (0.5 * tone + 0.6 * noise() * Math.exp(-t * 18)) * 0.8;
});

let prev = 0;
const hat = render(0.08, (t) => {
  const n = noise();
  const highpassed = n - prev; // crude first-order high-pass
  prev = n;
  return highpassed * Math.exp(-t * 60) * 0.35;
});

// 808-style bass: a long sine with a short pitch drop (90 Hz -> 48 Hz) and
// gentle tanh saturation for some upper harmonics. Uses no noise, so adding
// it doesn't change the other samples.
const bass808 = render(1.4, (t) => {
  const phase = 2 * Math.PI * (48 * t + (42 / 18) * (1 - Math.exp(-t * 18)));
  const attack = Math.min(1, t / 0.003);
  return Math.tanh(1.8 * Math.sin(phase)) * attack * Math.exp(-t * 2.6) * 0.75;
});

function toWav(samples) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  samples.forEach((s, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return buf;
}

const dir = new URL('../public/samples/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, samples] of Object.entries({ kick, snare, hat, '808': bass808 })) {
  writeFileSync(new URL(`${name}.wav`, dir), toWav(samples));
  console.log(`wrote public/samples/${name}.wav`);
}
