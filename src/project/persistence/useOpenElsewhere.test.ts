// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RELEASE_DELAY_MS, useOpenElsewhere } from './useOpenElsewhere';

/** Exclusive locks, granted in order. */
function createFakeLocks() {
  const tails = new Map<string, Promise<void>>();
  return {
    request: async (name: string, { signal }: { signal: AbortSignal }, callback: () => Promise<void> | undefined) => {
      const turn = (tails.get(name) ?? Promise.resolve()).then(() => (signal.aborted ? undefined : callback()));
      tails.set(name, turn);
      return turn;
    },
  } as unknown as LockManager;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const wait = () => act(() => vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS));

it('warns the second tab, until the first closes the project', async () => {
  const locks = createFakeLocks();
  const first = renderHook(({ id }) => useOpenElsewhere(id, locks), { initialProps: { id: 'a' } });
  await wait();
  const second = renderHook(() => useOpenElsewhere('a', locks));
  expect(second.result.current).toBe(false);
  await wait();
  expect(second.result.current).toBe(true);
  expect(first.result.current).toBe(false);
  first.rerender({ id: 'b' });
  await wait();
  expect(second.result.current).toBe(false);
  expect(first.result.current).toBe(false);
});

it('stays quiet where locks are not supported', async () => {
  const { result } = renderHook(() => useOpenElsewhere('a', undefined));
  await wait();
  expect(result.current).toBe(false);
});
