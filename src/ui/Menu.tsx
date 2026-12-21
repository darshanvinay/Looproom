import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FLAT } from './styles';

export interface MenuItem {
  label: string;
  /** Shown at the right, e.g. a shortcut. */
  detail?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** A drop-down in the toolbar. Pass `items` for commands, or `children` for something to read. */
export function Menu({ label, items, children }: { label: string; items?: readonly MenuItem[]; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    // Capture, so Escape closes the menu instead of also clearing a selection.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`${FLAT} ${open ? 'bg-raised' : ''}`}
      >
        {label}
      </button>
      {open && (
        <div className="absolute top-full left-0 z-50 mt-1 min-w-52 rounded border border-edge bg-panel p-1 shadow-xl">
          {items?.map(({ label: name, detail, disabled, onSelect }) => (
            <button
              key={name}
              type="button"
              disabled={disabled}
              onClick={() => {
                setOpen(false);
                onSelect();
              }}
              className="flex h-8 w-full items-center justify-between gap-6 rounded px-2.5 text-left whitespace-nowrap hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent"
            >
              {name}
              {detail && (
                <span aria-hidden className="text-xs text-quiet">
                  {detail}
                </span>
              )}
            </button>
          ))}
          {children}
        </div>
      )}
    </div>
  );
}
