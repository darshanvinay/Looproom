import { formatShortcut } from './shortcuts';

/** The part of the screen a command works on. */
export type Pane = 'playlist' | 'pianoRoll' | 'channelRack' | 'mixer';

/** Something the user can do from the keyboard or a menu. */
export interface Command {
  id: string;
  label: string;
  /** For the Help list, where the label depends on the moment ("Undo move clips"). */
  help?: string;
  /** See shortcuts.ts. The first one is shown in menus. */
  shortcuts?: readonly string[];
  /** Only while this part of the screen is in use. Everywhere if left out. */
  pane?: Pane;
  enabled?: boolean;
  /** Runs again while the key is held down. */
  repeats?: boolean;
  run: () => void;
}

export const inPane = (command: Command, pane: Pane) => command.pane === undefined || command.pane === pane;

export function menuItem(command: Command, mac: boolean) {
  const shortcut = command.shortcuts?.[0];
  return {
    label: command.label,
    detail: shortcut && formatShortcut(shortcut, mac),
    disabled: command.enabled === false,
    onSelect: command.run,
  };
}

/** Keys and what they do, for Help. Commands that do the same in several places are listed once. */
export function shortcutList(commands: readonly Command[], mac: boolean): (readonly [keys: string, action: string])[] {
  const rows = new Map<string, Set<string>>();
  for (const { label, help = label, shortcuts = [] } of commands) {
    const keys = rows.get(help) ?? rows.set(help, new Set()).get(help)!;
    for (const shortcut of shortcuts) keys.add(formatShortcut(shortcut, mac));
  }
  return [...rows].filter(([, keys]) => keys.size > 0).map(([action, keys]) => [[...keys].join(' or '), action] as const);
}
