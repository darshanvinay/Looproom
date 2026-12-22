// @vitest-environment jsdom
import { cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shortcutList, type Command } from './commands';
import { formatShortcut, isKeyTaken, isMacPlatform, matchesShortcut } from './shortcuts';
import { useShortcuts } from './useShortcuts';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});
const press = (key: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });

describe('matching', () => {
  it('uses Cmd on a Mac and Ctrl elsewhere', () => {
    expect(matchesShortcut(press('z', { metaKey: true }), 'mod+z', true)).toBe(true);
    expect(matchesShortcut(press('z', { ctrlKey: true }), 'mod+z', true)).toBe(false);
    expect(matchesShortcut(press('z', { ctrlKey: true }), 'mod+z', false)).toBe(true);
    expect(matchesShortcut(press('z', { metaKey: true }), 'mod+z', false)).toBe(false);
    expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
    expect(isMacPlatform({ platform: 'Win32' })).toBe(false);
  });

  it('needs exactly the modifiers', () => {
    const redo = press('Z', { metaKey: true, shiftKey: true });
    expect(matchesShortcut(redo, 'mod+shift+z', true)).toBe(true);
    expect(matchesShortcut(redo, 'mod+z', true)).toBe(false);
    expect(matchesShortcut(press('ArrowLeft', { altKey: true }), 'arrowleft', true)).toBe(false);
    expect(matchesShortcut(press('d'), 'mod+d', true)).toBe(false);
  });

  it('follows the letter on the key, or its place where the key has no such letter', () => {
    expect(matchesShortcut(press('z', { code: 'KeyW', metaKey: true }), 'mod+z', true)).toBe(true); // AZERTY
    expect(matchesShortcut(press('я', { code: 'KeyZ', metaKey: true }), 'mod+z', true)).toBe(true);
  });

  it('writes shortcuts the way each platform does', () => {
    expect(formatShortcut('mod+shift+z', true)).toBe('⇧⌘Z');
    expect(formatShortcut('mod+shift+z', false)).toBe('Ctrl+Shift+Z');
    expect(formatShortcut('arrowleft', false)).toBe('←');
  });
});

it('knows which elements need the key themselves', () => {
  document.body.innerHTML = `<input id="text"><input id="range" type="range"><select id="select"></select>
    <button id="button"></button><div id="edit" contenteditable="true"><b id="inner"></b></div><div id="clip" role="button"></div>`;
  const taken = (id: string, key: string, init = {}) => isKeyTaken(press(key, init), document.getElementById(id));
  expect(taken('text', 'Delete')).toBe(true);
  expect(taken('text', 'z', { metaKey: true })).toBe(true);
  expect(taken('inner', 'Backspace')).toBe(true);
  expect(taken('range', 'ArrowLeft')).toBe(true);
  expect(taken('range', 'Delete')).toBe(false);
  expect(taken('range', 'z', { metaKey: true })).toBe(false);
  expect(taken('select', 'ArrowUp')).toBe(true);
  expect(taken('button', ' ', { code: 'Space' })).toBe(true);
  expect(taken('button', 'Delete')).toBe(false);
  expect(taken('clip', ' ', { code: 'Space' })).toBe(false);
});

describe('the listener', () => {
  const command = (over: Partial<Command>): Command => ({ id: 'x', label: 'X', shortcuts: ['delete'], run: vi.fn(), ...over });
  const listen = (commands: Command[], pane: 'playlist' | 'pianoRoll' = 'playlist') => renderHook((p) => useShortcuts(commands, p.pane, true), { initialProps: { pane } });

  it('runs the command of the pane in use', () => {
    const [clips, notes] = [command({ pane: 'playlist' }), command({ pane: 'pianoRoll' })];
    const { rerender } = listen([clips, notes]);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    rerender({ pane: 'pianoRoll' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(clips.run).toHaveBeenCalledTimes(1);
    expect(notes.run).toHaveBeenCalledTimes(2);
  });

  it('repeats only what may repeat', () => {
    const [once, again] = [command({ shortcuts: ['space'] }), command({ shortcuts: ['mod+z'], repeats: true })];
    listen([once, again]);
    fireEvent.keyDown(document.body, { key: ' ', repeat: true });
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true, repeat: true });
    expect(once.run).not.toHaveBeenCalled();
    expect(again.run).toHaveBeenCalledTimes(1);
  });

  it('keeps the browser from acting on a shortcut that has nothing to do', () => {
    const save = command({ shortcuts: ['mod+s'], enabled: false });
    listen([save, command({ enabled: false })]);
    expect(fireEvent.keyDown(document.body, { key: 's', metaKey: true })).toBe(false);
    expect(fireEvent.keyDown(document.body, { key: 'Delete' })).toBe(true);
    expect(save.run).not.toHaveBeenCalled();
  });
});

it('lists each action once in Help', () => {
  const run = () => {};
  const list = shortcutList(
    [
      { id: 'a', label: 'Undo move clips', help: 'Undo', shortcuts: ['mod+z'], run },
      { id: 'b', label: 'Delete clips', help: 'Delete', shortcuts: ['delete', 'backspace'], pane: 'playlist', run },
      { id: 'c', label: 'Delete notes', help: 'Delete', shortcuts: ['delete', 'backspace'], pane: 'pianoRoll', run },
      { id: 'd', label: 'No shortcut', run },
    ],
    false,
  );
  expect(list).toEqual([['Ctrl+Z', 'Undo'], ['Delete or Backspace', 'Delete']]);
});
