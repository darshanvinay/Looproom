import { fadeEnd } from './additive';
import { noise } from './noise';

export interface StringSettings {
  /** 0 is a soft fingertip on nylon, 1 a hard pick on steel. */
  brightness: number;
  /** Seconds a middle C takes to die away. Lower notes ring longer. */
  decay: number;
  /** Where along the string it's plucked, 0..0.5. Near the end sounds thin and sharp. */
  pick: number;
  /** How much of the wooden body is heard, 0..1. */
  body: number;
  /** A buzzing bridge, as on a sitar, 0..1. */
  buzz?: number;
}

/** Hz, level and width of a guitar body's own notes. */
const BODY = [
  [102, 1, 12],
  [205, 0.8, 18],
  [410, 0.45, 40],
  [760, 0.3, 90],
] as const;

/**
 * A plucked string (Karplus-Strong): a burst of noise goes round a loop as long
 * as one wave of the note, losing a little of its high end each time.
 */
export function pluckString(settings: StringSettings, frequency: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const { brightness, pick, body, buzz = 0 } = settings;
  const decay = settings.decay * Math.min(2.2, Math.max(0.3, (261.6 / frequency) ** 0.6));
  const out = new Float32Array(Math.ceil(Math.min(7, decay * 0.9) * sampleRate));
  const angle = (2 * Math.PI * frequency) / sampleRate;

  // The loop's filter averages neighbours. How much depends on the string; high notes need less.
  const soften = 0.5 * (1 - brightness) ** 1.5 * Math.min(1, 700 / frequency) + 0.02;
  const filterLoss = Math.hypot(1 - soften + soften * Math.cos(angle), soften * Math.sin(angle));
  const filterDelay = Math.atan2(soften * Math.sin(angle), 1 - soften + soften * Math.cos(angle)) / angle;
  const gain = Math.min(0.99999, 10 ** (-3 / (decay * frequency)) / filterLoss);

  // The loop has to last exactly one wave, or the note is out of tune: whole samples plus an all-pass for the rest.
  const wanted = sampleRate / frequency - filterDelay;
  const whole = Math.floor(wanted - 0.2);
  const rest = wanted - whole;
  const allPass = Math.sin(((1 - rest) * angle) / 2) / Math.sin(((1 + rest) * angle) / 2);

  const loop = new Float32Array(whole);
  const random = noise(Math.round(frequency));
  const follow = 1 - Math.exp(-(0.12 + 2.2 * brightness ** 1.5));
  let smooth = 0;
  for (let i = 0; i < whole; i++) {
    smooth += follow * (random() - smooth);
    loop[i] = smooth;
  }
  // Plucking at a point leaves out the waves that stand still there.
  const gap = Math.max(1, Math.round(whole * pick));
  const plucked = loop.map((s, i) => s - loop[(i - gap + whole) % whole]!);
  const mean = plucked.reduce((sum, s) => sum + s, 0) / whole;
  const loudest = plucked.reduce((max, s) => Math.max(max, Math.abs(s - mean)), 1e-6);
  loop.set(plucked.map((s) => (s - mean) / loudest));

  let [filterIn, allIn, allOut, at] = [0, 0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    const wave = loop[at]!;
    out[i] = wave;
    let filtered = gain * ((1 - soften) * wave + soften * filterIn);
    filterIn = wave;
    // The bridge touches the string on one side of each swing.
    if (buzz > 0 && filtered > 0) filtered -= buzz * 0.35 * filtered * filtered;
    const passed = allPass * filtered + allIn - allPass * allOut;
    allIn = filtered;
    allOut = passed;
    loop[at] = passed;
    at = at + 1 === whole ? 0 : at + 1;
  }

  if (body > 0) addBody(out, body, sampleRate);
  // The finger lets go over a moment.
  for (let i = 0; i < 32; i++) out[i]! *= i / 32;
  fadeEnd(out, sampleRate, 0.2);
  return out;
}

function addBody(out: Float32Array, amount: number, sampleRate: number): void {
  const dry = out.slice();
  for (const [frequency, level, width] of BODY) {
    const radius = Math.exp((-Math.PI * width) / sampleRate);
    const a1 = 2 * radius * Math.cos((2 * Math.PI * frequency) / sampleRate);
    const a2 = -radius * radius;
    const input = (1 - radius) * level * amount * 1.6;
    let [y1, y2, x2, x1] = [0, 0, 0, 0];
    for (let i = 0; i < out.length; i++) {
      const x = dry[i]!;
      const y = input * (x - x2) + a1 * y1 + a2 * y2;
      [y2, y1, x2, x1] = [y1, y, x1, x];
      out[i]! += y;
    }
  }
}
