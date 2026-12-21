import type { PointerEvent } from 'react';

/** Pointer x inside the element the handler is on. Follows scrolling. */
export function pointerX(e: { currentTarget: HTMLElement; clientX: number }): number {
  return e.clientX - e.currentTarget.getBoundingClientRect().left;
}

/** Keep receiving moves after the pointer leaves the element. */
export function capturePointer(e: PointerEvent<HTMLElement>): void {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    // Synthetic events (tests) have no active pointer.
  }
}
