import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled])';

/** A window that must be answered first. The keyboard can't reach the app behind it. Escape cancels. */
export function Dialog({ title, onCancel, children }: { title: string; onCancel: () => void; children: ReactNode }) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;

  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = root.current?.querySelector<HTMLElement>('[data-autofocus]') ?? root.current;
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    // Capture, so the app's own shortcuts don't also run.
    const onKeyDown = (e: KeyboardEvent) => {
      const inside = root.current?.contains(e.target as Node) ?? false;
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel.current();
      } else if (e.key === 'Tab') {
        const stops = [...(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
        const edge = e.shiftKey ? stops[0] : stops.at(-1);
        if (inside && document.activeElement !== edge && document.activeElement !== root.current) return;
        e.preventDefault();
        (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
      } else if (inside) {
        return; // stopped below, once the dialog has had it
      } else e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-app/70 p-4">
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => e.stopPropagation()}
        className="flex max-h-full w-md max-w-full flex-col gap-4 rounded border border-edge bg-panel p-4 shadow-xl outline-none"
      >
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
