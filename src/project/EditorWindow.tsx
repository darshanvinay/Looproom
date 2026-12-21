import type { ReactNode } from 'react';
import { Icon } from '../ui/Icon';
import { FLAT } from '../ui/styles';

interface EditorWindowProps {
  title: string;
  /** Extra controls in the title bar. */
  tools?: ReactNode;
  height: number;
  /** Fills the space instead of sharing it with the playlist. */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onClose: () => void;
  children: ReactNode;
}

/** A window docked under the playlist. */
export function EditorWindow({ title, tools, height, expanded, onExpandedChange, onClose, children }: EditorWindowProps) {
  return (
    <section
      aria-label={title}
      className={`flex min-h-0 flex-col border-t-[3px] border-edge bg-panel ${expanded ? 'flex-1' : 'max-h-[62%] shrink-0'}`}
      style={expanded ? undefined : { height }}
    >
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-3 bg-bar pl-2.5">
        <h2 className="font-semibold">{title}</h2>
        {tools}
        <div className="ml-auto flex">
          <button
            type="button"
            aria-label={expanded ? 'Shrink window' : 'Expand window'}
            title={expanded ? 'Share the space with the playlist' : 'Fill the space'}
            className={FLAT}
            onClick={() => onExpandedChange(!expanded)}
          >
            <Icon name={expanded ? 'shrink' : 'expand'} size={13} />
          </button>
          <button type="button" aria-label="Close window" title="Close" className={FLAT} onClick={onClose}>
            <Icon name="close" size={13} />
          </button>
        </div>
      </div>
      {children}
    </section>
  );
}
