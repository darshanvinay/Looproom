/** Peak level per side, linear: 1 is as loud as the output can go. */
export interface Levels {
  left: number;
  right: number;
}

/** ~43 ms at 48 kHz, so reading once per screen frame misses nothing. */
const WINDOW = 2048;

/** Measures what passes a node, without being in its way. Only made while someone is looking. */
export class Meter {
  private readonly splitter: ChannelSplitterNode;
  private readonly sides: readonly [AnalyserNode, AnalyserNode];
  private readonly samples = new Float32Array(WINDOW);

  constructor(
    context: BaseAudioContext,
    private readonly source: AudioNode,
  ) {
    this.splitter = context.createChannelSplitter(2);
    const side = (output: number) => {
      const analyser = context.createAnalyser();
      analyser.fftSize = WINDOW;
      this.splitter.connect(analyser, output);
      return analyser;
    };
    this.sides = [side(0), side(1)];
    source.connect(this.splitter);
  }

  read(): Levels {
    return { left: this.peak(this.sides[0]), right: this.peak(this.sides[1]) };
  }

  dispose(): void {
    this.source.disconnect(this.splitter);
    this.splitter.disconnect();
  }

  private peak(analyser: AnalyserNode): number {
    analyser.getFloatTimeDomainData(this.samples);
    let peak = 0;
    for (const sample of this.samples) peak = Math.max(peak, Math.abs(sample));
    return peak;
  }
}
