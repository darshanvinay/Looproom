/** The loudest point in each of `buckets` equal parts of the sound, 0..1, for drawing it. */
export function waveformPeaks(channel: Float32Array, buckets: number): number[] {
  const size = channel.length / buckets;
  // Long files have thousands of samples per bucket; looking at a few hundred draws the same picture.
  const stride = Math.max(1, Math.floor(size / 200));
  return Array.from({ length: buckets }, (_, bucket) => {
    let peak = 0;
    const end = Math.min(channel.length, Math.ceil((bucket + 1) * size));
    for (let i = Math.floor(bucket * size); i < end; i += stride) peak = Math.max(peak, Math.abs(channel[i]!));
    return Math.min(1, peak);
  });
}
