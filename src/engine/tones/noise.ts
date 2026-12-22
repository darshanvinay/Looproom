/** Numbers from -1 to 1 that look random but repeat for the same seed, so a sound is the same every time. */
export function noise(seed: number): () => number {
  let state = seed * 7919 + 1;
  return () => {
    state = (state * 48271) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
}
