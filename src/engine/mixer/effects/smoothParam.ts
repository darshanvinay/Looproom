import { glide } from '../../glide';

/** An audio setting that starts at a value and glides to each new one. Setting the same value does nothing. */
export class SmoothParam {
  constructor(
    private readonly param: AudioParam,
    private readonly context: BaseAudioContext,
    private value: number,
  ) {
    param.value = value;
  }

  set(value: number): void {
    if (value === this.value) return;
    this.value = value;
    glide(this.param, value, this.context);
  }
}
