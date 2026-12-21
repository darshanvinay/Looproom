import { useEffect, useRef, useState, type DragEvent } from 'react';
import { patternDragType } from '../arrangement/patternDrag';
import { TRACK_STYLES } from '../arrangement/trackStyles';
import type { AssetMetadata } from '../assets/asset';
import { filesFromDrop } from '../assets/importFiles';
import type { Assets } from '../assets/useAssets';
import { INSTRUMENTS } from '../sequencer/instruments';
import { FOCUS } from '../ui/styles';
import { Folder, ROW } from './BrowserFolder';
import { ImportedSounds, type PreviewState } from './ImportedSounds';
import type { LibraryPattern } from './projectState';

interface BrowserProps {
  patterns: readonly LibraryPattern[];
  currentPatternId: string;
  onOpenPattern: (id: string) => void;
  /** Place a pattern on its track without dragging. */
  onAddClip: (pattern: LibraryPattern) => void;
  onPreviewInstrument: (id: string) => void;
  onPreviewSynth: () => void;
  assets: Assets;
  /** Rejects if the sound can't be loaded. */
  onPreviewAsset: (asset: AssetMetadata) => Promise<void>;
  onAssetRemoved: (asset: AssetMetadata) => void;
}

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => e.dataTransfer?.types.includes('Files') ?? false;

/** The left panel: this project's patterns the sounds that come with the app, and the user's own. */
export function Browser({
  patterns,
  currentPatternId,
  onOpenPattern,
  onAddClip,
  onPreviewInstrument,
  onPreviewSynth,
  assets,
  onPreviewAsset,
  onAssetRemoved,
}: BrowserProps) {
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<PreviewState>(null);
  const latestPreview = useRef(0);
  const [dropping, setDropping] = useState(false);
  useMissedDropGuard();

  const previewAsset = async (asset: AssetMetadata) => {
    const request = ++latestPreview.current;
    const report = (state: PreviewState) => {
      if (request === latestPreview.current) setPreview(state);
    };
    report({ id: asset.id, status: 'loading' });
    try {
      await onPreviewAsset(asset);
      report(null);
    } catch (error) {
      console.warn('Looproom: could not play an imported sound', error);
      report({ id: asset.id, status: 'failed' });
    }
  };

  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropping(true);
  };
  const onDrop = (e: DragEvent) => {
    setDropping(false);
    if (!hasFiles(e)) return;
    e.preventDefault();
    void assets.importFiles(filesFromDrop(e.dataTransfer));
  };

  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  const shownPatterns = patterns.filter((p) => matches(p.name));
  const shownDrums = INSTRUMENTS.filter((i) => matches(i.label));

  return (
    <aside
      aria-label="Browser"
      className={`flex w-54 shrink-0 flex-col border-r-2 border-edge bg-panel max-lg:hidden ${dropping ? 'outline-2 -outline-offset-2 outline-accent' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={onDrop}
    >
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
        <Folder name="Instruments" count={matches('Synth') ? 1 : 0}>
          {matches('Synth') && (
            <button type="button" className={ROW} title="Hear Synth" onClick={onPreviewSynth}>
              Synth
            </button>
          )}
        </Folder>
        <Folder name="Samples" count={shownDrums.length}>
          {shownDrums.map(({ id, label }) => (
            <button key={id} type="button" className={ROW} title={`Hear ${label}`} onClick={() => onPreviewInstrument(id)}>
              {label}
            </button>
          ))}
        </Folder>
        <ImportedSounds
          assets={assets}
          search={search}
          preview={preview}
          onPreview={(asset) => void previewAsset(asset)}
          onRemoved={onAssetRemoved}
        />
      </div>
    </aside>
  );
}

/** Dropping a file beside the browser panel would make the page navigate to that file. */
function useMissedDropGuard() {
  useEffect(() => {
    const ignore = (e: globalThis.DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'none';
    };
    window.addEventListener('dragover', ignore);
    window.addEventListener('drop', ignore);
    return () => {
      window.removeEventListener('dragover', ignore);
      window.removeEventListener('drop', ignore);
    };
  }, []);
}
