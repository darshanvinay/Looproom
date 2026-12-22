/** Long enough to avoid a click, short enough to feel immediate. */
export const GLIDE_SECONDS = 0.01;

/** Move a setting to a new value without the click or zipper noise of setting it at once. */
export function glide(param: AudioParam, value: number, context: BaseAudioContext): void {
  const now = context.currentTime;
  param.cancelScheduledValues(now);
  param.setTargetAtTime(value, now, GLIDE_SECONDS / 3);
}
