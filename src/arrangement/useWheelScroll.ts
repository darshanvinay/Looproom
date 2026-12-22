import { useEffect, type RefObject } from 'react';

/**
 * Lets a plain mouse wheel scroll along the timeline: over the ruler always,
 * over the tracks when they all fit, so there is nothing to scroll down to.
 * Swiping sideways and Shift with the wheel already work in the browser.
 */
export function useWheelScroll(scroller: RefObject<HTMLElement | null>, ruler: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const allTracksFit = view.scrollHeight <= view.clientHeight;
      if (!allTracksFit && !ruler.current?.contains(e.target as Node)) return;
      e.preventDefault();
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? view.clientWidth : 1;
      view.scrollLeft += e.deltaY * unit;
    };
    // React's own wheel events can't be kept from the browser.
    view.addEventListener('wheel', onWheel, { passive: false });
    return () => view.removeEventListener('wheel', onWheel);
  }, [scroller, ruler]);
}
