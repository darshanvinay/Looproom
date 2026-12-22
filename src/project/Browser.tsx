import { useEffect, useRef, useState, type DragEvent } from 'react';
import { patternDragType } from '../arrangement/patternDrag';
import { TRACK_STYLES } from '../arrangement/trackStyles';
import type { AssetMetadata } from '../assets/asset';
import { filesFromDrop } from '../assets/importFiles';
import type { Assets } from '../assets/useAssets';
import { PRESET_GROUPS, SYNTH_PRESETS, type SynthPreset } from '../engine';
import { dragSound } from '../sounds/sound';
import { INSTRUMENTS } from '../sequencer/instruments';
import { isFileDrag } from '../ui/pointer';
import { FOCUS } from '../ui/styles';
import { Folder, NESTED_ROW, ROW } from './BrowserFolder';
import { ImportedSounds, type PreviewState } from './ImportedSounds';
import { trackSourceOf, type LibraryPattern } from './projectState';

interface BrowserProps {
  patterns: readonly LibraryPattern[];
  currentPatternId: string;
  onOpenPattern: (id: string) => void;
  /** Place a pattern on its track without dragging. */
  onAddClip: (pattern: LibraryPattern) => void;
  onPreviewInstrument: (id: string) => void;
  onPreviewPreset: (preset: SynthPreset) => void;
  /** Melodies whose imported sound is gone. */
  silentPatternIds: ReadonlySet<string>;
  /** Names of the melodies that use a sound. */
  usersOf: (asset: AssetMetadata) => string[];
  /** Names of the user's other projects that use a sound. */
  otherProjectsUsing: (asset: AssetMetadata) => Promise<string[]>;
  assets: Assets;
  /** Rejects if the sound can't be loaded. */
  onPreviewAsset: (asset: AssetMetadata) => Promise<void>;
  onAssetRemoved: (asset: AssetMetadata) => void;
}

/** The left panel: this project's patterns the sounds that come with the app, and the user's own. */
export function Browser({
  patterns,
  currentPatternId,
  onOpenPattern,
  onAddClip,
  onPreviewInstrument,
  onPreviewPreset,
  silentPatternIds,
  usersOf,
  otherProjectsUsing,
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
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropping(true);
  };
  const onDrop = (e: DragEvent) => {
    setDropping(false);
    if (!isFileDrag(e)) return;
    e.preventDefault();
    void assets.importFiles(filesFromDrop(e.dataTransfer));
  };

  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  const shownPatterns = patterns.filter((p) => matches(p.name));
  // "bass" finds the group as well as every name with bass in it.
  const shownPresets = SYNTH_PRESETS.filter((p) => matches(p.name) || matches(p.group));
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
                title={`Click to ${pattern.source === 'audio' ? 'hear' : 'edit'} ${pattern.name}, or drag it onto the playlist`}
                onDragStart={(e) => {
                  e.dataTransfer.setData(patternDragType(trackSourceOf(pattern)), pattern.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => onOpenPattern(pattern.id)}
                className={`${ROW} ${pattern.id === currentPatternId ? 'bg-bar' : ''}`}
              >
                <span className={`h-2 w-2 shrink-0 ${TRACK_STYLES[pattern.source].solid}`} />
                <span className={`truncate ${silentPatternIds.has(pattern.id) ? '' : 'pr-6'}`}>{pattern.name}</span>
                {silentPatternIds.has(pattern.id) && (
                  <span className="ml-auto pr-6 text-xs whitespace-nowrap text-red-300">no sound</span>
                )}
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
        <Folder name="Instruments" count={shownPresets.length}>
          {PRESET_GROUPS.map((group) => {
            const presets = shownPresets.filter((p) => p.group === group);
            return (
              presets.length > 0 && (
                <Folder key={group} name={group} count={presets.length} nested forceOpen={search.trim() !== ''}>
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      draggable
                      className={NESTED_ROW}
                      title={`Hear ${preset.name}, or drag it onto the playlist or piano roll`}
                      onDragStart={(e) => dragSound(e.dataTransfer, { kind: 'preset', id: preset.id })}
                      onClick={() => onPreviewPreset(preset)}
                    >
                      <span className="truncate">{preset.name}</span>
                    </button>
                  ))}
                </Folder>
              )
            );
          })}
        </Folder>
        <Folder name="Samples" count={shownDrums.length}>
          {shownDrums.map(({ id, label, sampleUrl }) => (
            <button
              key={id}
              type="button"
              draggable
              className={ROW}
              title={`Hear ${label}, or drag it onto the playlist or piano roll`}
              onDragStart={(e) => dragSound(e.dataTransfer, { kind: 'sample', url: sampleUrl, name: label })}
              onClick={() => onPreviewInstrument(id)}
            >
              {label}
            </button>
          ))}
        </Folder>
        <ImportedSounds
          assets={assets}
          search={search}
          preview={preview}
          usersOf={usersOf}
          otherProjectsUsing={otherProjectsUsing}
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
      if (e.defaultPrevented || !isFileDrag(e)) return;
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
