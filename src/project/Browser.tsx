import { useState, type ReactNode } from 'react';
import { patternDragType } from '../arrangement/patternDrag';
import { TRACK_STYLES } from '../arrangement/trackStyles';
import { INSTRUMENTS } from '../sequencer/instruments';
import { FOCUS } from '../ui/styles';
import type { LibraryPattern } from './projectState';

interface BrowserProps {
  patterns: readonly LibraryPattern[];
  currentPatternId: string;
  onOpenPattern: (id: string) => void;
  /** Place a pattern on its track without dragging. */
  onAddClip: (pattern: LibraryPattern) => void;
  onPreviewInstrument: (id: string) => void;
  onPreviewSynth: () => void;
}

const ROW = `flex h-[26px] w-full items-center gap-2 rounded-sm pr-2 pl-7 text-left hover:bg-raised ${FOCUS}`;

/** The left panel: this project's patterns and the sounds that come with the app. */
export function Browser({
  patterns,
  currentPatternId,
  onOpenPattern,
  onAddClip,
  onPreviewInstrument,
  onPreviewSynth,
}: BrowserProps) {
  const [search, setSearch] = useState('');
  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  const shownPatterns = patterns.filter((p) => matches(p.name));
  const shownDrums = INSTRUMENTS.filter((i) => matches(i.label));

  return (
    <aside aria-label="Browser" className="flex w-54 shrink-0 flex-col border-r-2 border-edge bg-panel max-lg:hidden">
      <h2 className="flex h-8 shrink-0 items-center bg-bar px-2.5 font-semibold">Browser</h2>
      <div className="p-2">
        <input
          type="search"
          aria-label="Search the browser"
          placeholder="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`h-7 w-full rounded border border-edge bg-lcd px-2 placeholder:text-quiet ${FOCUS}`}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4">
        <Folder name="Current project" count={shownPatterns.length}>
          {shownPatterns.map((pattern) => (
            <div key={pattern.id} className="group relative">
              <button
                type="button"
                draggable
                aria-current={pattern.id === currentPatternId || undefined}
                title={`Click to edit ${pattern.name}, or drag it onto the playlist`}
                onDragStart={(e) => {
                  e.dataTransfer.setData(patternDragType(pattern.source), pattern.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => onOpenPattern(pattern.id)}
                className={`${ROW} ${pattern.id === currentPatternId ? 'bg-bar' : ''}`}
              >
                <span className={`h-2 w-2 shrink-0 ${TRACK_STYLES[pattern.source].solid}`} />
                <span className="truncate pr-6">{pattern.name}</span>
              </button>
              <button
                type="button"
                aria-label={`Add ${pattern.name} to the playlist`}
                title="Add to the playlist at the playhead"
                onClick={() => onAddClip(pattern)}
                className={`absolute inset-y-0 right-0 w-7 rounded-sm text-quiet hover:bg-raised-hi hover:text-ink ${FOCUS}`}
              >
                +
              </button>
            </div>
          ))}
        </Folder>
        <Folder name="Drums" count={shownDrums.length}>
          {shownDrums.map(({ id, label }) => (
            <button key={id} type="button" className={ROW} title={`Hear ${label}`} onClick={() => onPreviewInstrument(id)}>
              {label}
            </button>
          ))}
        </Folder>
        <Folder name="Synths" count={matches('Synth') ? 1 : 0}>
          {matches('Synth') && (
            <button type="button" className={ROW} title="Hear Synth" onClick={onPreviewSynth}>
              Synth
            </button>
          )}
        </Folder>
        <Folder name="My drum packs" count={0}>
          <p className="mx-2 mt-1 ml-7 rounded border border-dashed border-raised-hi p-2 text-[13px] leading-4 text-quiet">
            Coming later: your own drum packs and sounds.
          </p>
        </Folder>
      </div>
    </aside>
  );
}

function Folder({ name, count, children }: { name: string; count: number; children: ReactNode }) {
  return (
    <details open className="group/folder">
      <summary
        className={`flex h-[26px] cursor-pointer list-none items-center gap-2 rounded-sm px-2 font-semibold hover:bg-raised ${FOCUS}`}
      >
        <span aria-hidden className="grid h-3 w-3 place-items-center text-xs leading-none text-quiet transition-transform group-open/folder:rotate-90">
          ▸
        </span>
        {name}
        {count > 0 && <span className="ml-auto text-xs font-normal text-quiet">{count}</span>}
      </summary>
      {children}
    </details>
  );
}
