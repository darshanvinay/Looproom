import { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES, formatBytes, type AssetCategory, type AssetMetadata } from '../assets/asset';
import type { ImportResult } from '../assets/assetLibrary';
import { filesFromInput } from '../assets/importFiles';
import type { Assets } from '../assets/useAssets';
import { assetUrl } from '../engine';
import { dragSound } from '../sounds/sound';
import { FLAT, FOCUS, RAISED } from '../ui/styles';
import { Folder, NESTED_ROW } from './BrowserFolder';

export type PreviewState = { id: string; status: 'loading' | 'failed' } | null;

interface ImportedSoundsProps {
  assets: Assets;
  /** The browser's search text. */
  search: string;
  preview: PreviewState;
  onPreview: (asset: AssetMetadata) => void;
  onRemoved: (asset: AssetMetadata) => void;
  /** Names of the melodies that use a sound. */
  usersOf: (asset: AssetMetadata) => string[];
  /** Names of the user's other projects that use a sound. */
  otherProjectsUsing: (asset: AssetMetadata) => Promise<string[]>;
}

/** The user's own sounds: importing, finding, hearing, renaming and deleting them. */
export function ImportedSounds({ assets, search, preview, onPreview, onRemoved, usersOf, otherProjectsUsing }: ImportedSoundsProps) {
  const { status, assets: all, progress, usage, error } = assets;
  const [category, setCategory] = useState<AssetCategory | 'all'>('all');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const query = search.trim().toLowerCase();
  const filtering = query !== '' || category !== 'all';
  const groups = useMemo(
    () =>
      groupByFolder(
        all.filter(
          (a) =>
            (category === 'all' || a.category === category) &&
            `${a.name} ${a.folder} ${a.category}`.toLowerCase().includes(query),
        ),
      ),
    [all, category, query],
  );
  const shown = groups.reduce((n, g) => n + g.assets.length, 0);
  // Keep the chosen type listed even after its last sound is deleted.
  const categories = CATEGORIES.filter((c) => c === category || all.some((a) => a.category === c));

  const onPicked = (input: HTMLInputElement) => {
    void assets.importFiles(filesFromInput(input.files ?? []));
    input.value = ''; // so picking the same file again is noticed
  };
  const remove = async (asset: AssetMetadata) => {
    const users = usersOf(asset);
    let warning = users.length > 0 ? ` ${users.join(', ')} will go silent.` : '';
    try {
      const projects = await otherProjectsUsing(asset);
      if (projects.length > 0) warning += ` These other projects use it too: ${projects.join(', ')}.`;
    } catch {
      warning += ' Your other projects could not be checked, and may use it too.';
    }
    const question = `Delete "${asset.name}" from your sounds?${warning} The original file on your computer is not touched.`;
    if (!window.confirm(question)) return;
    if (await assets.remove(asset.id)) onRemoved(asset);
  };

  const importButton = `${RAISED} h-7 flex-1 disabled:opacity-40 ${FOCUS}`;
  return (
    <Folder name="Imported" count={shown}>
      <div className="flex flex-col gap-2 px-2 pt-1 pb-2 text-[13px] leading-4">
        <div className="flex gap-1.5">
          <button type="button" className={importButton} disabled={!!progress} onClick={() => fileInput.current?.click()}>
            Import files
          </button>
          <button type="button" className={importButton} disabled={!!progress} onClick={() => folderInput.current?.click()}>
            Import folder
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          accept=".wav,.wave,.mp3"
          aria-label="Sound files to import"
          onChange={(e) => onPicked(e.currentTarget)}
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          hidden
          aria-label="Folder to import"
          {...{ webkitdirectory: '' }}
          onChange={(e) => onPicked(e.currentTarget)}
        />

        {progress && (
          <p role="status">{progress.total === 0 ? 'Reading files…' : `Importing ${progress.done} of ${progress.total}…`}</p>
        )}
        {assets.lastImport && <ImportReport result={assets.lastImport} onDismiss={assets.dismissImport} />}
        {error && (
          <p role="alert" className="text-red-300">
            {error}
          </p>
        )}

        {status === 'loading' && <p className="text-quiet">Loading your sounds…</p>}
        {status === 'failed' && (
          <div role="alert" className="text-red-300">
            Your sounds could not be opened. Browser storage may be blocked.
            <button type="button" className={`${FLAT} text-ink underline`} onClick={assets.retry}>
              Try again
            </button>
          </div>
        )}
        {status === 'ready' && all.length === 0 && !progress && (
          <p className="rounded border border-dashed border-raised-hi p-2 text-quiet">
            Drop WAV or MP3 files or folders here. They stay on this computer.
          </p>
        )}
        {all.length > 0 && (
          <select
            aria-label="Show one type of sound"
            value={category}
            onChange={(e) => setCategory(e.target.value as AssetCategory | 'all')}
            className={`h-7 rounded border border-edge bg-lcd px-1.5 ${FOCUS}`}
          >
            <option value="all">All types</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
        {all.length > 0 && shown === 0 && <p className="text-quiet">No imported sounds match.</p>}
      </div>

      {groups.map((group) => (
        <Folder key={group.name} name={group.name} count={group.assets.length} nested forceOpen={filtering}>
          {group.assets.map((asset) =>
            asset.id === renamingId ? (
              <RenameField
                key={asset.id}
                name={asset.name}
                onDone={(name) => {
                  setRenamingId(null);
                  if (name !== null) void assets.rename(asset, name);
                }}
              />
            ) : (
              <AssetRow
                key={asset.id}
                asset={asset}
                preview={preview?.id === asset.id ? preview.status : null}
                onPreview={() => onPreview(asset)}
                onRename={() => setRenamingId(asset.id)}
                onRemove={() => void remove(asset)}
              />
            ),
          )}
        </Folder>
      ))}

      {usage && all.length > 0 && (
        <p className="px-2 pt-2 text-xs text-quiet">
          {formatBytes(usage.used)} used
          {usage.available !== null && `, ${formatBytes(usage.available)} available`}
        </p>
      )}
    </Folder>
  );
}

interface AssetRowProps {
  asset: AssetMetadata;
  preview: 'loading' | 'failed' | null;
  onPreview: () => void;
  onRename: () => void;
  onRemove: () => void;
}

function AssetRow({ asset, preview, onPreview, onRename, onRemove }: AssetRowProps) {
  const action = `grid w-6 place-items-center rounded-sm text-quiet hover:bg-raised-hi hover:text-ink ${FOCUS}`;
  return (
    <div className="group/row relative">
      <button
        type="button"
        draggable
        className={NESTED_ROW}
        aria-busy={preview === 'loading'}
        title={`Hear ${asset.name}, or drag it onto the playlist or piano roll (${asset.fileName}, ${formatBytes(asset.size)})`}
        onDragStart={(e) => dragSound(e.dataTransfer, { kind: 'sample', url: assetUrl(asset.id), name: asset.name })}
        onClick={onPreview}
      >
        <span className="truncate group-focus-within/row:pr-11 group-hover/row:pr-11">{asset.name}</span>
        {preview === 'loading' && <span className="text-xs text-quiet">Loading…</span>}
      </button>
      <div className="absolute top-0 right-0 flex h-[26px] opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        <button type="button" className={action} aria-label={`Rename ${asset.name}`} title="Rename" onClick={onRename}>
          ✎
        </button>
        <button type="button" className={action} aria-label={`Delete ${asset.name}`} title="Delete" onClick={onRemove}>
          ×
        </button>
      </div>
      {preview === 'failed' && (
        <p role="alert" className="pr-2 pb-1 pl-9 text-xs text-red-300">
          This sound can't be played. The file may be missing or damaged.
        </p>
      )}
    </div>
  );
}

/** `onDone(null)` means cancelled. */
function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => input.current?.select(), []);

  // Enter and Escape remove the field, which can fire `blur` as well.
  const finish = (result: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(result);
  };
  return (
    <div className="pr-2 pl-7">
      <input
        ref={input}
        aria-label={`New name for ${name}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => finish(value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish(value);
          if (e.key === 'Escape') finish(null);
        }}
        className={`h-[26px] w-full rounded border border-edge bg-lcd px-1.5 ${FOCUS}`}
      />
    </div>
  );
}

const MAX_LISTED = 5;

function ImportReport({ result, onDismiss }: { result: ImportResult; onDismiss: () => void }) {
  const { added, duplicates, rejected } = result;
  const parts: string[] = [];
  if (added.length > 0) parts.push(`${added.length} added`);
  if (duplicates.length > 0) parts.push(`${duplicates.length} already imported`);
  if (rejected.length > 0) parts.push(`${rejected.length} not imported`);
  return (
    <div role="status" className="rounded border border-edge bg-lcd p-2">
      <div className="flex items-start justify-between gap-2">
        <p>{parts.length > 0 ? `${parts.join(', ')}.` : 'No WAV or MP3 files found.'}</p>
        <button type="button" aria-label="Dismiss import result" className={`text-quiet hover:text-ink ${FOCUS}`} onClick={onDismiss}>
          ×
        </button>
      </div>
      {rejected.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1 break-words text-red-300">
          {rejected.slice(0, MAX_LISTED).map(({ fileName, reason }, i) => (
            <li key={i}>
              {fileName}: {reason}
            </li>
          ))}
          {rejected.length > MAX_LISTED && <li>and {rejected.length - MAX_LISTED} more</li>}
        </ul>
      )}
    </div>
  );
}

interface Group {
  name: string;
  assets: AssetMetadata[];
}

/** Sounds from an imported folder stay in it; loose files are grouped by type. */
function groupByFolder(assets: readonly AssetMetadata[]): Group[] {
  const groups = new Map<string, AssetMetadata[]>();
  for (const asset of assets) {
    const name = asset.folder || asset.category;
    const group = groups.get(name);
    if (group) group.push(asset);
    else groups.set(name, [asset]);
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
  return [...groups].map(([name, list]) => ({ name, assets: list.sort(byName) })).sort(byName);
}
