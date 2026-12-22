import { CompressorCore } from './compressorCore';

/**
 * Runs the compressor on the audio thread. Loaded by worklets.ts, never
 * imported by the app: it only works inside an AudioWorklet.
 */

// The audio thread's own globals, which TypeScript's DOM types leave out.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

/** How often the amount of reduction is reported, for the meter. */
const REPORTS_PER_SECOND = 30;

const param = (name: string, minValue: number, maxValue: number, defaultValue: number) =>
  ({ name, minValue, maxValue, defaultValue, automationRate: 'k-rate' }) as const;

class CompressorProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      param('threshold', -100, 0, -18),
      param('ratio', 1, 100, 3),
      param('knee', 0, 60, 6),
      param('attack', 0.0001, 5, 0.01),
      param('release', 0.001, 10, 0.15),
    ];
  }

  private readonly core = new CompressorCore(sampleRate);
  private alive = true;
  private sinceReport = 0;
  private reported = 0;

  constructor() {
    super();
    this.port.onmessage = () => (this.alive = false);
  }

  process([input]: Float32Array[][], [output]: Float32Array[][], params: Record<string, Float32Array>): boolean {
    const value = (name: string) => params[name]![0]!;
    this.core.process(input!, output!, {
      threshold: value('threshold'),
      ratio: value('ratio'),
      knee: value('knee'),
      attack: value('attack'),
      release: value('release'),
    });
    this.sinceReport += output![0]!.length;
    if (this.sinceReport >= sampleRate / REPORTS_PER_SECOND) {
      this.sinceReport = 0;
      const { reduction } = this.core;
      if (Math.abs(reduction - this.reported) > 0.05 || (reduction === 0 && this.reported !== 0)) {
        this.reported = reduction;
        this.port.postMessage(reduction);
      }
    }
    // True keeps it running through silence; false lets the browser free it.
    return this.alive;
  }
}

registerProcessor('looproom-compressor', CompressorProcessor);
