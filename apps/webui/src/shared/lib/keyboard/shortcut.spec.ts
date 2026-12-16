import { describe, expect, test } from 'bun:test';
import { compileShortcutCatalog, SHORTCUTS } from '@/shared/config/shortcuts';
import { formatShortcutText, formatShortcutTokens, matchShortcut, parseShortcut } from './shortcut';

describe('shortcut engine', () => {
  test('Mod resolves to Cmd on macOS and Ctrl elsewhere', () => {
    expect(parseShortcut('Mod+Shift+KeyF', 'mac')).toEqual({
      code: 'KeyF',
      ctrlKey: false,
      metaKey: true,
      altKey: false,
      shiftKey: true,
    });
    expect(parseShortcut('Mod+Shift+KeyF', 'other')).toEqual({
      code: 'KeyF',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: true,
    });
  });

  test('matches by physical code regardless of layout character', () => {
    const matcher = parseShortcut('Mod+KeyB', 'other');
    expect(
      matchShortcut(matcher, {
        code: 'KeyB',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      matchShortcut(matcher, {
        code: 'KeyB',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      }),
    ).toBe(false);
  });

  test('formats platform-specific tokens and question mark', () => {
    expect(formatShortcutTokens('Mod+Shift+KeyF', 'mac')).toEqual(['⇧', '⌘', 'F']);
    expect(formatShortcutTokens('Mod+Shift+KeyF', 'other')).toEqual(['Ctrl', 'Shift', 'F']);
    expect(formatShortcutTokens('Shift+Slash', 'other')).toEqual(['?']);
    expect(formatShortcutTokens('Mod+Alt+BracketRight', 'mac')).toEqual(['⌥', '⌘', ']']);
    expect(formatShortcutText(['⇧', '⌘', 'F'], 'mac')).toBe('⇧⌘F');
    expect(formatShortcutText(['Ctrl', 'Shift', 'F'], 'other')).toBe('Ctrl+Shift+F');
  });

  test('catalog compiles and has unique default bindings per platform', () => {
    for (const platform of ['mac', 'other'] as const) {
      const catalog = compileShortcutCatalog(platform);
      expect(catalog.size).toBe(SHORTCUTS.length);
      const seen = new Set<string>();
      for (const matchers of catalog.values()) {
        for (const matcher of matchers) {
          const key = [
            matcher.code,
            matcher.ctrlKey,
            matcher.metaKey,
            matcher.altKey,
            matcher.shiftKey,
          ].join(':');
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }
    }
  });
});
