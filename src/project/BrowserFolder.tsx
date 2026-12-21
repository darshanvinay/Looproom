import { useState, type ReactNode } from 'react';
import { FOCUS } from '../ui/styles';

const ROW_BASE = `flex h-[26px] w-full items-center gap-2 rounded-sm pr-2 text-left hover:bg-raised ${FOCUS}`;
/** One line in the browser that does something when clicked. */
export const ROW = `${ROW_BASE} pl-7`;
/** The same, inside a nested folder. */
export const NESTED_ROW = `${ROW_BASE} pl-9`;

interface FolderProps {
  name: string;
  count: number;
  children: ReactNode;
  /** A folder inside another. Starts closed, since a sample pack can be long. */
  nested?: boolean;
  /** Show the contents whatever the user last chose, e.g. while searching. */
  forceOpen?: boolean;
}

export function Folder({ name, count, children, nested = false, forceOpen = false }: FolderProps) {
  const [chosenOpen, setChosenOpen] = useState(!nested);
  const open = chosenOpen || forceOpen;
  return (
    <section aria-label={name}>
      <button
        type="button"
        aria-expanded={open}
        title={nested ? name : undefined}
        onClick={() => setChosenOpen(!open)}
        className={`${ROW_BASE} ${nested ? 'pl-4' : 'pl-2 font-semibold'}`}
      >
        <span
          aria-hidden
          className={`grid h-3 w-3 shrink-0 place-items-center text-xs leading-none text-quiet transition-transform ${open ? 'rotate-90' : ''}`}
        >
          ▸
        </span>
        <span className="truncate">{name}</span>
        {count > 0 && (
          <span aria-hidden className="ml-auto text-xs font-normal text-quiet">
            {count}
          </span>
        )}
      </button>
      {/* Not rendered while closed: a pack can hold thousands of sounds. */}
      {open && children}
    </section>
  );
}
