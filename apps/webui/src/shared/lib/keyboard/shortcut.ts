export type ShortcutPlatform = 'mac' | 'other';

export interface ShortcutMatcher {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export interface ShortcutKeyboardEvent {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

interface ResolvedModifiers {
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

interface RawModifiers extends ResolvedModifiers {
  mod: boolean;
}

interface ParsedCombo {
  key: string;
  modifiers: ResolvedModifiers;
}

const MODIFIER_ALIASES: Record<string, 'mod' | 'ctrl' | 'meta' | 'alt' | 'shift'> = {
  Mod: 'mod',
  Ctrl: 'ctrl',
  Control: 'ctrl',
  Meta: 'meta',
  Cmd: 'meta',
  Command: 'meta',
  Alt: 'alt',
  Option: 'alt',
  Shift: 'shift',
};

const KEY_TOKEN_PATTERN = /^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|[A-Z][A-Za-z]+)$/;

function parseRawCombo(combo: string): { key: string; modifiers: RawModifiers } {
  const parts = combo.split('+').map((part) => part.trim());
  const key = parts[parts.length - 1] ?? '';
  if (key.length === 0 || Object.hasOwn(MODIFIER_ALIASES, key)) {
    throw new Error(`Shortcut is missing a key: ${combo}`);
  }
  if (!KEY_TOKEN_PATTERN.test(key)) {
    throw new Error(`Unsupported shortcut key "${key}" in ${combo}`);
  }
  const modifiers: RawModifiers = {
    mod: false,
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
  };
  for (const part of parts.slice(0, -1)) {
    const alias = MODIFIER_ALIASES[part];
    if (!alias) {
      throw new Error(`Unknown shortcut modifier "${part}" in ${combo}`);
    }
    modifiers[alias] = true;
  }
  return { key, modifiers };
}

function resolveModifiers(combo: string, platform: ShortcutPlatform): ParsedCombo {
  const { key, modifiers } = parseRawCombo(combo);
  const resolved: ResolvedModifiers = {
    ctrl: modifiers.ctrl,
    meta: modifiers.meta,
    alt: modifiers.alt,
    shift: modifiers.shift,
  };
  if (modifiers.mod) {
    if (platform === 'mac') {
      resolved.meta = true;
    } else {
      resolved.ctrl = true;
    }
  }
  return { key, modifiers: resolved };
}

export function detectShortcutPlatform(): ShortcutPlatform {
  if (typeof navigator === 'undefined') {
    return 'other';
  }
  return /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? 'mac' : 'other';
}

export function parseShortcut(combo: string, platform: ShortcutPlatform): ShortcutMatcher {
  const { key, modifiers } = resolveModifiers(combo, platform);
  return {
    code: key,
    ctrlKey: modifiers.ctrl,
    metaKey: modifiers.meta,
    altKey: modifiers.alt,
    shiftKey: modifiers.shift,
  };
}

export function matchShortcut(matcher: ShortcutMatcher, event: ShortcutKeyboardEvent): boolean {
  return (
    event.code === matcher.code &&
    event.ctrlKey === matcher.ctrlKey &&
    event.metaKey === matcher.metaKey &&
    event.altKey === matcher.altKey &&
    event.shiftKey === matcher.shiftKey
  );
}

function formatKeyToken(code: string, platform: ShortcutPlatform): string {
  if (/^Key[A-Z]$/.test(code)) {
    return code.slice(3);
  }
  if (/^Digit[0-9]$/.test(code)) {
    return code.slice(5);
  }
  switch (code) {
    case 'Slash':
      return '/';
    case 'Comma':
      return ',';
    case 'Period':
      return '.';
    case 'BracketLeft':
      return '[';
    case 'BracketRight':
      return ']';
    case 'Backspace':
      return platform === 'mac' ? '⌫' : 'Backspace';
    case 'Enter':
      return platform === 'mac' ? '↵' : 'Enter';
    case 'Escape':
      return 'Esc';
    case 'Space':
      return 'Space';
    case 'ArrowLeft':
      return platform === 'mac' ? '←' : 'Left';
    case 'ArrowRight':
      return platform === 'mac' ? '→' : 'Right';
    case 'ArrowUp':
      return platform === 'mac' ? '↑' : 'Up';
    case 'ArrowDown':
      return platform === 'mac' ? '↓' : 'Down';
    default:
      return code;
  }
}

export function formatShortcutTokens(combo: string, platform: ShortcutPlatform): string[] {
  const { key, modifiers } = resolveModifiers(combo, platform);
  if (key === 'Slash' && modifiers.shift && !modifiers.ctrl && !modifiers.meta && !modifiers.alt) {
    return ['?'];
  }
  const tokens: string[] = [];
  if (modifiers.ctrl) {
    tokens.push(platform === 'mac' ? '⌃' : 'Ctrl');
  }
  if (modifiers.alt) {
    tokens.push(platform === 'mac' ? '⌥' : 'Alt');
  }
  if (modifiers.shift) {
    tokens.push(platform === 'mac' ? '⇧' : 'Shift');
  }
  if (modifiers.meta) {
    tokens.push(platform === 'mac' ? '⌘' : 'Meta');
  }
  tokens.push(formatKeyToken(key, platform));
  return tokens;
}

export function formatShortcutText(tokens: readonly string[], platform: ShortcutPlatform): string {
  const separator = platform === 'mac' ? '' : '+';
  return tokens.join(separator);
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return (
    target.closest(
      "input, textarea, select, [contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']",
    ) !== null
  );
}
