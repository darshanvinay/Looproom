import { formatShortcut, isMacPlatform } from '../commands/shortcuts';
import { Icon, type IconName } from './Icon';
import { FOCUS } from './styles';

/** What the pointer does in the playlist or the piano roll. */
export type ToolId = 'select' | 'pencil' | 'paint' | 'slice' | 'delete' | 'mute' | 'slip';

interface Tool {
  label: string;
  icon: IconName;
  /** A plain letter, the same in both places. */
  shortcut: string;
  cursor: string;
}

export const TOOLS: Record<ToolId, Tool> = {
  select: { label: 'Select', icon: 'select', shortcut: 'e', cursor: 'cursor-default' },
  pencil: { label: 'Pencil', icon: 'pencil', shortcut: 'p', cursor: 'cursor-crosshair' },
  paint: { label: 'Paint', icon: 'paint', shortcut: 'b', cursor: 'cursor-cell' },
  slice: { label: 'Slice', icon: 'slice', shortcut: 'c', cursor: 'cursor-col-resize' },
  delete: { label: 'Delete', icon: 'delete', shortcut: 'd', cursor: 'cursor-pointer' },
  mute: { label: 'Mute', icon: 'mute', shortcut: 't', cursor: 'cursor-pointer' },
  slip: { label: 'Slip', icon: 'slip', shortcut: 's', cursor: 'cursor-ew-resize' },
};

export const PLAYLIST_TOOLS: readonly ToolId[] = ['select', 'pencil', 'paint', 'slice', 'delete', 'mute', 'slip'];
export const PIANO_ROLL_TOOLS: readonly ToolId[] = ['pencil', 'select', 'paint', 'slice', 'delete', 'mute'];

/** Where pressing on something moves it, or resizes it at an edge. */
export const movesThings = (tool: ToolId) => tool === 'select' || tool === 'pencil';

interface ToolPickerProps {
  label: string;
  tools: readonly ToolId[];
  value: ToolId;
  onChange: (tool: ToolId) => void;
}

export function ToolPicker({ label, tools, value, onChange }: ToolPickerProps) {
  return (
    <div className="flex gap-0.5" role="group" aria-label={label}>
      {tools.map((id) => {
        const { label: name, icon, shortcut } = TOOLS[id];
        return (
          <button
            key={id}
            type="button"
            aria-label={`${name} tool`}
            aria-pressed={value === id}
            title={`${name} (${formatShortcut(shortcut, isMacPlatform())})`}
            onClick={() => onChange(id)}
            className={`flex h-6 w-7 items-center justify-center rounded ${FOCUS} ${value === id ? 'bg-accent text-on-accent' : 'hover:bg-raised'}`}
          >
            <Icon name={icon} size={15} />
          </button>
        );
      })}
    </div>
  );
}
