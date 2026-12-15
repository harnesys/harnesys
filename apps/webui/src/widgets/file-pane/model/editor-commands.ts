import type * as monacoNs from 'monaco-editor';

export interface EditorMenuAction {
  id: string;
  label: string;
  keybinding: string | null;
  children?: EditorMenuAction[];
}

export interface EditorMenuSection {
  items: EditorMenuAction[];
}

export interface EditorCommandPaletteItem {
  id: string;
  label: string;
  alias: string;
  description: string;
  keybinding: string | null;
}

export interface EditorKeybindings {
  [commandId: string]: string | null;
}

const COMMAND_PALETTE_ITEM_ID = '__commandPalette';

const NAVIGATION_ACTIONS: Array<{ id: string; label: string }> = [
  { id: 'editor.action.revealDefinition', label: 'Go to Definition' },
  { id: 'editor.action.goToReferences', label: 'Go to References' },
  { id: 'editor.action.quickOutline', label: 'Go to Symbol...' },
];

const PEEK_ACTIONS: Array<{ id: string; label: string }> = [
  { id: 'editor.action.peekDefinition', label: 'Peek Definition' },
  { id: 'editor.action.peekDeclaration', label: 'Peek Declaration' },
  { id: 'editor.action.peekTypeDefinition', label: 'Peek Type Definition' },
  { id: 'editor.action.peekImplementation', label: 'Peek Implementation' },
  { id: 'editor.action.referenceSearch.trigger', label: 'Peek References' },
];

const MODIFICATION_ACTIONS: Array<{ id: string; label: string }> = [
  { id: 'editor.action.rename', label: 'Rename Symbol' },
  { id: 'editor.action.changeAll', label: 'Change All Occurrences' },
  { id: 'editor.action.formatDocument', label: 'Format Document' },
  { id: 'editor.action.formatSelection', label: 'Format Selection' },
];

const CLIPBOARD_ACTIONS: Array<{ id: string; label: string }> = [
  { id: 'editor.action.clipboardCutAction', label: 'Cut' },
  { id: 'editor.action.clipboardCopyAction', label: 'Copy' },
  { id: 'editor.action.clipboardPasteAction', label: 'Paste' },
];

const COMMAND_PALETTE_ACTION_ID = 'editor.action.quickCommand';

export function buildEditorContextMenu(
  editor: monacoNs.editor.IStandaloneCodeEditor,
  keybindings: EditorKeybindings,
  readOnly: boolean,
): EditorMenuSection[] {
  const sections: EditorMenuSection[] = [];
  const navigation = NAVIGATION_ACTIONS.map((item) =>
    contextAction(editor, item, keybindings),
  ).filter(isMenuAction);
  const peek = PEEK_ACTIONS.map((item) => contextAction(editor, item, keybindings)).filter(
    isMenuAction,
  );
  if (peek.length > 0) {
    navigation.push({
      id: '__peek',
      label: 'Peek',
      keybinding: null,
      children: peek,
    });
  }
  if (navigation.length > 0) {
    sections.push({ items: navigation });
  }
  const modification = MODIFICATION_ACTIONS.map((item) =>
    contextAction(editor, item, keybindings),
  ).filter(isMenuAction);
  if (modification.length > 0) {
    sections.push({ items: modification });
  }
  const clipboard = CLIPBOARD_ACTIONS.map((item) => {
    if (readOnly && (item.id.endsWith('CutAction') || item.id.endsWith('PasteAction'))) {
      return null;
    }
    return contextAction(editor, item, keybindings);
  }).filter(isMenuAction);
  if (clipboard.length > 0) {
    sections.push({ items: clipboard });
  }
  const paletteAction = editor.getAction(COMMAND_PALETTE_ACTION_ID);
  sections.push({
    items: [
      {
        id: COMMAND_PALETTE_ITEM_ID,
        label: cleanLabel(paletteAction?.label ?? '') || 'Command Palette',
        keybinding: keybindings[COMMAND_PALETTE_ACTION_ID] ?? null,
      },
    ],
  });
  return sections;
}

export function isCommandPaletteItem(action: EditorMenuAction): boolean {
  return action.id === COMMAND_PALETTE_ITEM_ID;
}

export function flattenMenuItemIds(sections: EditorMenuSection[]): string[] {
  const ids: string[] = [];
  for (const section of sections) {
    for (const item of section.items) {
      if (item.children) {
        for (const child of item.children) {
          ids.push(child.id);
        }
        continue;
      }
      ids.push(item.id === COMMAND_PALETTE_ITEM_ID ? COMMAND_PALETTE_ACTION_ID : item.id);
    }
  }
  return ids;
}

export function collectEditorCommands(
  editor: monacoNs.editor.IStandaloneCodeEditor,
  keybindings: EditorKeybindings,
): EditorCommandPaletteItem[] {
  const seen = new Set<string>();
  const commands: EditorCommandPaletteItem[] = [];
  for (const action of editor.getSupportedActions()) {
    if (!action.id || seen.has(action.id)) {
      continue;
    }
    seen.add(action.id);
    const label = cleanLabel(action.label) || cleanLabel(action.alias) || action.id;
    const description = commandDescription(action.metadata?.description);
    commands.push({
      id: action.id,
      label,
      alias: cleanLabel(action.alias),
      description,
      keybinding: keybindings[action.id] ?? null,
    });
  }
  return commands;
}

function contextAction(
  editor: monacoNs.editor.IStandaloneCodeEditor,
  item: { id: string; label: string },
  keybindings: EditorKeybindings,
): EditorMenuAction | null {
  const action = editor.getAction(item.id);
  if (!action?.isSupported()) {
    return null;
  }
  return {
    id: item.id,
    label: cleanLabel(action.label) || item.label,
    keybinding: keybindings[item.id] ?? null,
  };
}

function isMenuAction(value: EditorMenuAction | null): value is EditorMenuAction {
  return value !== null;
}

function cleanLabel(raw: string): string {
  return raw
    .replace(/^\$\([^)]+\)\s*/, '')
    .replaceAll('&&', '')
    .trim();
}

function commandDescription(raw: unknown): string {
  if (typeof raw === 'string') {
    return raw;
  }
  if (raw && typeof raw === 'object' && 'value' in raw && typeof raw.value === 'string') {
    return raw.value;
  }
  return '';
}

interface ResolvedKeybindingLike {
  getLabel(): string | null;
}

interface KeybindingServiceLike {
  lookupKeybinding(commandId: string): ResolvedKeybindingLike | undefined;
}

const keybindingCache = new Map<string, string | null>();
let keybindingServicePromise: Promise<KeybindingServiceLike> | null = null;

async function keybindingService(): Promise<KeybindingServiceLike> {
  keybindingServicePromise ??= Promise.all([
    import('monaco-editor/editor/standalone/browser/standaloneServices.js'),
    import('monaco-editor/platform/keybinding/common/keybinding.js'),
  ]).then(([{ StandaloneServices }, { IKeybindingService }]) =>
    StandaloneServices.get(IKeybindingService),
  );
  return keybindingServicePromise;
}

export async function lookupEditorKeybindings(ids: string[]): Promise<EditorKeybindings> {
  const missing = ids.filter((id) => !keybindingCache.has(id));
  if (missing.length > 0) {
    try {
      const service = await keybindingService();
      for (const id of missing) {
        keybindingCache.set(id, service.lookupKeybinding(id)?.getLabel() ?? null);
      }
    } catch {
      for (const id of missing) {
        keybindingCache.set(id, null);
      }
    }
  }
  const labels: EditorKeybindings = {};
  for (const id of ids) {
    labels[id] = keybindingCache.get(id) ?? null;
  }
  return labels;
}
