import {
  detectShortcutPlatform,
  formatShortcutText,
  formatShortcutTokens,
  parseShortcut,
  type ShortcutMatcher,
  type ShortcutPlatform,
} from '@/shared/lib/keyboard/shortcut';

export type ShortcutGroupId = 'general' | 'tabs' | 'files' | 'editing';

export interface ShortcutGroup {
  id: ShortcutGroupId;
  label: string;
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  { id: 'general', label: 'General' },
  { id: 'tabs', label: 'Tabs' },
  { id: 'files', label: 'Files' },
  { id: 'editing', label: 'Editing' },
];

export type ShortcutId =
  | 'shortcuts.open'
  | 'settings.open'
  | 'screen.lock'
  | 'theme.toggle'
  | 'sidebar.toggle'
  | 'tab.next'
  | 'tab.previous'
  | 'tab.close'
  | 'files.find'
  | 'files.replace'
  | 'files.stage'
  | 'files.delete'
  | 'files.copy'
  | 'files.paste'
  | 'save';

export type ShortcutKeys = readonly [string, ...string[]];

export interface ShortcutDefinition {
  id: ShortcutId;
  group: ShortcutGroupId;
  title: string;
  keys: ShortcutKeys;
  allowInEditable?: boolean;
  allowInModal?: boolean;
  allowRepeat?: boolean;
}

export const SHORTCUTS = [
  {
    id: 'shortcuts.open',
    group: 'general',
    title: 'Keyboard shortcuts',
    keys: ['Mod+Slash', 'Shift+Slash'],
  },
  {
    id: 'settings.open',
    group: 'general',
    title: 'Open settings',
    keys: ['Mod+Comma'],
  },
  {
    id: 'screen.lock',
    group: 'general',
    title: 'Lock screen',
    keys: ['Mod+Shift+KeyL'],
    allowInEditable: true,
    allowInModal: true,
  },
  {
    id: 'theme.toggle',
    group: 'general',
    title: 'Toggle theme',
    keys: ['KeyD'],
  },
  {
    id: 'sidebar.toggle',
    group: 'general',
    title: 'Toggle sidebar',
    keys: ['Mod+KeyB'],
  },
  {
    id: 'tab.next',
    group: 'tabs',
    title: 'Next tab',
    keys: ['Mod+Alt+BracketRight'],
    allowRepeat: true,
  },
  {
    id: 'tab.previous',
    group: 'tabs',
    title: 'Previous tab',
    keys: ['Mod+Alt+BracketLeft'],
    allowRepeat: true,
  },
  {
    id: 'tab.close',
    group: 'tabs',
    title: 'Close active tab',
    keys: ['Mod+KeyW'],
    allowInEditable: true,
  },
  {
    id: 'files.find',
    group: 'files',
    title: 'Find in files',
    keys: ['Mod+Shift+KeyF'],
  },
  {
    id: 'files.replace',
    group: 'files',
    title: 'Replace in files',
    keys: ['Mod+Shift+KeyR'],
  },
  {
    id: 'files.stage',
    group: 'files',
    title: 'Stage selected files',
    keys: ['Mod+Alt+KeyA'],
  },
  {
    id: 'files.delete',
    group: 'files',
    title: 'Delete selected files',
    keys: ['Mod+Backspace'],
  },
  {
    id: 'files.copy',
    group: 'files',
    title: 'Copy selected files',
    keys: ['Mod+KeyC'],
  },
  {
    id: 'files.paste',
    group: 'files',
    title: 'Paste files',
    keys: ['Mod+KeyV'],
  },
  {
    id: 'save',
    group: 'editing',
    title: 'Save changes',
    keys: ['Mod+KeyS'],
    allowInEditable: true,
  },
] as const satisfies readonly ShortcutDefinition[];

const SHORTCUT_MAP = new Map<string, ShortcutDefinition>(
  SHORTCUTS.map((definition): [string, ShortcutDefinition] => [definition.id, definition]),
);

export function getShortcutDefinition(id: ShortcutId): ShortcutDefinition {
  const definition = SHORTCUT_MAP.get(id);
  if (!definition) {
    throw new Error(`Unknown shortcut: ${id}`);
  }
  return definition;
}

export function compileShortcutCatalog(
  platform: ShortcutPlatform,
): ReadonlyMap<ShortcutId, readonly ShortcutMatcher[]> {
  const compiled = SHORTCUTS.map((definition): [ShortcutId, readonly ShortcutMatcher[]] => [
    definition.id,
    definition.keys.map((combo) => parseShortcut(combo, platform)),
  ]);
  return new Map(compiled);
}

export function shortcutLabel(id: ShortcutId, platform = detectShortcutPlatform()): string {
  const definition = getShortcutDefinition(id);
  const tokens = formatShortcutTokens(definition.keys[0], platform);
  return formatShortcutText(tokens, platform);
}

export function shortcutBindings(
  id: ShortcutId,
  platform: ShortcutPlatform,
  all: boolean,
): string[][] {
  const definition = getShortcutDefinition(id);
  const combos = all ? definition.keys : [definition.keys[0]];
  return combos.map((combo) => formatShortcutTokens(combo, platform));
}
