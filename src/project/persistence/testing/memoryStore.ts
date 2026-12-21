import { vi } from 'vitest';
import type { ProjectSlot } from '../projectStore';

/** A ProjectStore that keeps its text in a Map. */
export function createMemoryStore(initial: Partial<Record<ProjectSlot, string>> = {}) {
  const slots = new Map(Object.entries(initial) as [ProjectSlot, string][]);
  return {
    slots,
    read: vi.fn(async (slot: ProjectSlot) => slots.get(slot) ?? null),
    write: vi.fn(async (slot: ProjectSlot, text: string) => void slots.set(slot, text)),
  };
}
