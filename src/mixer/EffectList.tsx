import { useState, type PointerEvent } from 'react';
import { EFFECT_TYPES, type EffectConfig, type EffectType } from '../engine';
import { Icon } from '../ui/Icon';
import { capturePointer } from '../ui/pointer';
import { FOCUS, LCD } from '../ui/styles';
import { EFFECT_NAMES } from './effectControls';
import { MAX_EFFECTS } from './mixerState';

const ROW_HEIGHT = 32;

interface EffectListProps {
  effects: readonly EffectConfig[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  onAdd: (type: EffectType) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onEnabledChange: (id: string, enabled: boolean) => void;
}

/** A channel's effects in the order the sound passes them. Drag a name to move it. */
export function EffectList({ effects, selectedId, onSelect, onAdd, onRemove, onMove, onEnabledChange }: EffectListProps) {
  /** Moves only when it's let go: each move interrupts the channel for a moment. */
  const [drag, setDrag] = useState<{ id: string; startY: number; offset: number } | null>(null);

  const targetOf = (index: number, offset: number) => Math.min(effects.length - 1, Math.max(0, index + Math.round(offset / ROW_HEIGHT)));
  const onPointerMove = (e: PointerEvent) => drag && setDrag({ ...drag, offset: e.clientY - drag.startY });
  const onPointerUp = (index: number) => {
    if (!drag) return;
    setDrag(null);
    const to = targetOf(index, drag.offset);
    if (to !== index) onMove(drag.id, to);
  };

  return (
    <section aria-label="Effects">
      <h3 className="mb-1 text-xs text-quiet">Effects, first to last</h3>
      <ol>
        {effects.map((effect, index) => {
          const { id, type, enabled } = effect;
          const name = EFFECT_NAMES[type];
          const dragged = drag?.id === id;
          return (
            <li
              key={id}
              className={`relative flex items-center gap-1 rounded border ${id === selectedId ? 'border-accent bg-raised' : 'border-edge bg-panel'} ${dragged ? 'z-10 opacity-80' : ''}`}
              style={{ height: ROW_HEIGHT, transform: dragged ? `translateY(${drag.offset}px)` : undefined }}
            >
              <button
                type="button"
                aria-label={`${name} on`}
                aria-pressed={enabled}
                title={enabled ? `Turn ${name} off to hear the channel without it` : `Turn ${name} on`}
                onClick={() => onEnabledChange(id, !enabled)}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${FOCUS}`}
              >
                <span className={`h-2.5 w-2.5 rounded-full border border-edge ${enabled ? 'bg-go' : 'bg-lcd'}`} />
              </button>
              <button
                type="button"
                aria-pressed={id === selectedId}
                title="Click to change it, drag to move it"
                onClick={() => onSelect(id)}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  setDrag({ id, startY: e.clientY, offset: 0 });
                  capturePointer(e);
                }}
                onPointerMove={onPointerMove}
                onPointerUp={() => onPointerUp(index)}
                onPointerCancel={() => setDrag(null)}
                className={`h-full min-w-0 flex-1 cursor-grab touch-none truncate rounded text-left active:cursor-grabbing ${enabled ? '' : 'text-quiet'} ${FOCUS}`}
              >
                {name}
              </button>
              <button
                type="button"
                aria-label={`Delete ${name}`}
                title={`Delete ${name}`}
                onClick={() => onRemove(id)}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded text-quiet hover:bg-raised-hi hover:text-ink ${FOCUS}`}
              >
                <Icon name="close" size={11} />
              </button>
            </li>
          );
        })}
      </ol>
      <select
        aria-label="Add effect"
        value=""
        disabled={effects.length >= MAX_EFFECTS}
        onChange={(e) => onAdd(e.target.value as EffectType)}
        className={`mt-1 h-7 w-full px-1.5 text-xs disabled:opacity-40 ${LCD} ${FOCUS}`}
      >
        <option value="">+ Add effect…</option>
        {EFFECT_TYPES.map((type) => (
          <option key={type} value={type}>
            {EFFECT_NAMES[type]}
          </option>
        ))}
      </select>
    </section>
  );
}
