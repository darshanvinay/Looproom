import { useEffect, useRef } from 'react';
import { inPane, type Command, type Pane } from './commands';
import { isKeyTaken, matchesShortcut } from './shortcuts';

/** The app's only shortcut listener. Menus and dialogs, while open, take their keys before it. */
export function useShortcuts(commands: readonly Command[], pane: Pane, mac: boolean): void {
  const latest = useRef({ commands, pane });
  latest.current = { commands, pane };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const matching = latest.current.commands.filter(
        (c) => inPane(c, latest.current.pane) && c.shortcuts?.some((s) => matchesShortcut(e, s, mac)),
      );
      if (matching.length === 0 || isKeyTaken(e, e.target as Element | null)) return;
      const command = matching.find((c) => c.enabled !== false);
      // Even with nothing to do, the browser must not take over: it would open its own Save or Bookmark window.
      if (command || e.metaKey || e.ctrlKey) e.preventDefault();
      if (command && (!e.repeat || command.repeats)) command.run();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mac]);
}
