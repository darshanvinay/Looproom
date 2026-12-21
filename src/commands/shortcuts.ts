/**
 * Keyboard shortcuts written as text, such as `mod+shift+z`. `mod` is Cmd on a
 * Mac and Ctrl elsewhere. Pure functions.
 */

export const isMacPlatform = (nav: Pick<Navigator, 'platform'> | undefined = globalThis.navigator): boolean =>
  /mac|iphone|ipad/i.test(nav?.platform ?? '');

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

function parse(shortcut: string) {
  const parts = shortcut.split('+');
  const key = parts.pop()!;
  return { key, mod: parts.includes('mod'), ctrl: parts.includes('ctrl'), shift: parts.includes('shift') };
}

/** The key's name as shortcuts write it. Letters go by position on keyboards that don't type a to z. */
function keyOf({ key = '', code = '' }: KeyPress): string {
  if (code === 'Space' || key === ' ') return 'space';
  const name = key.toLowerCase();
  if (/^[a-z]$/.test(name)) return name;
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  return letter && name.length === 1 ? letter.toLowerCase() : name;
}

export function matchesShortcut(e: KeyPress, shortcut: string, mac: boolean): boolean {
  const { key, mod, ctrl, shift } = parse(shortcut);
  return (
    keyOf(e) === key &&
    e.metaKey === (mac && mod) &&
    e.ctrlKey === (ctrl || (!mac && mod)) &&
    e.shiftKey === shift &&
    !e.altKey
  );
}

const NAMES: Record<string, string> = {
  space: 'Space',
  delete: 'Delete',
  backspace: 'Backspace',
  escape: 'Escape',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
};

export function formatShortcut(shortcut: string, mac: boolean): string {
  const { key, mod, ctrl, shift } = parse(shortcut);
  const name = NAMES[key] ?? key.toUpperCase();
  if (mac) return `${ctrl ? '⌃' : ''}${shift ? '⇧' : ''}${mod ? '⌘' : ''}${name}`;
  return [mod || ctrl ? 'Ctrl' : null, shift ? 'Shift' : null, name].filter(Boolean).join('+');
}

const TEXT_INPUTS = /^(text|search|number|email|password|tel|url|date|time)$/;

/** What already has a use for the key where the focus is. */
export function isKeyTaken(e: KeyPress, target: Element | null): boolean {
  if (!target?.closest) return false;
  if (target.closest('textarea, [contenteditable]:not([contenteditable="false"])')) return true;
  const input = target.closest('input');
  if (input && TEXT_INPUTS.test(input.type)) return true;
  if (e.metaKey || e.ctrlKey) return false;
  const key = keyOf(e);
  // A slider moves with the arrow keys, a drop-down with any plain key, and Space presses a button.
  if (input?.type === 'range') return key.startsWith('arrow');
  if (target.closest('select')) return true;
  return key === 'space' && target.closest('button, input') !== null;
}
