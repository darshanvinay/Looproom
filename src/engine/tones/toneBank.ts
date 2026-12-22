import { midiToFrequency } from '../pitch';
import { renderTone, type ToneId } from './tones';

export interface ToneNote {
  buffer: AudioBuffer;
  /** The note it was worked out for. */
  pitch: number;
  loops: boolean;
}

/** One note is worked out for every three; the ones between play it a little faster or slower. */
const PITCH_STEP = 3;
/** What the piano roll can reach. */
const [LOWEST, HIGHEST] = [36, 84];
/** Tones kept ready. Each takes 5 to 25 MB. */
const MAX_TONES = 12;

/** The notes of every tone in use, worked out once and shared by all instruments. */
export class ToneBank {
  /** Least recently used first. */
  private readonly tones = new Map<ToneId, Map<number, ToneNote>>();
  private readonly waiting: { id: ToneId; pitch: number }[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly context: BaseAudioContext) {}

  /** The nearest note there is. Works it out now if it isn't ready, which takes 5 to 60 ms. */
  note(id: ToneId, pitch: number): ToneNote {
    const notes = this.use(id);
    const nearest = Math.round(pitch / PITCH_STEP) * PITCH_STEP;
    let note = notes.get(nearest);
    if (!note) {
      const { channels, loops } = renderTone(id, midiToFrequency(nearest), this.context.sampleRate);
      const buffer = this.context.createBuffer(channels.length, channels[0]!.length, this.context.sampleRate);
      channels.forEach((samples, i) => buffer.copyToChannel(samples, i));
      note = { buffer, pitch: nearest, loops };
      notes.set(nearest, note);
    }
    return note;
  }

  /** Get a tone's notes ready bit by bit, from the middle outwards, leaving time for everything else. */
  prepare(id: ToneId, transpose = 0): void {
    const notes = this.use(id);
    const middle = Math.round((60 + transpose) / PITCH_STEP) * PITCH_STEP;
    for (let away = 0; away <= HIGHEST - LOWEST; away += PITCH_STEP) {
      for (const pitch of new Set([middle + away, middle - away])) {
        if (pitch < LOWEST + transpose - PITCH_STEP || pitch > HIGHEST + transpose + PITCH_STEP || notes.has(pitch)) continue;
        if (!this.waiting.some((w) => w.id === id && w.pitch === pitch)) this.waiting.push({ id, pitch });
      }
    }
    this.schedule();
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.waiting.length = 0;
    this.tones.clear();
  }

  private schedule(): void {
    if (this.timer !== undefined || this.waiting.length === 0) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const next = this.waiting.shift();
      // Dropped since, because too many others were chosen after it.
      if (next && this.tones.has(next.id)) this.note(next.id, next.pitch);
      this.schedule();
    }, 4);
  }

  private use(id: ToneId): Map<number, ToneNote> {
    const notes = this.tones.get(id) ?? new Map<number, ToneNote>();
    this.tones.delete(id);
    this.tones.set(id, notes);
    // Whatever still plays a dropped one keeps its buffer.
    for (const old of this.tones.keys()) {
      if (this.tones.size <= MAX_TONES) break;
      this.tones.delete(old);
    }
    return notes;
  }
}
