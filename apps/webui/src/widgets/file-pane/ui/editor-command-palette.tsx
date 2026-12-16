import { SearchIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import { Kbd } from '@/shared/ui/kbd';
import {
  collectEditorCommands,
  type EditorCommandPaletteItem,
  type EditorKeybindings,
  lookupEditorKeybindings,
} from '../model/editor-commands';
import { loadRecentEditorCommands, rememberEditorCommand } from '../model/recent-editor-commands';
import type { EditorCommandPaletteTrigger } from './monaco-editor-menu';

const COMMAND_PALETTE_ACTION_ID = 'editor.action.quickCommand';

interface EditorCommandPaletteProps {
  request: EditorCommandPaletteTrigger | null;
  onClose: () => void;
}

interface CommandGroup {
  label: string | null;
  items: EditorCommandPaletteItem[];
}

export function EditorCommandPalette({ request, onClose }: EditorCommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [baseCommands, setBaseCommands] = useState<EditorCommandPaletteItem[]>([]);
  const [keybindings, setKeybindings] = useState<EditorKeybindings>({});
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const paletteRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setQuery('');
    setSelectedIndex(0);
    if (!request) {
      setBaseCommands([]);
      setKeybindings({});
      setRecentIds([]);
      return;
    }
    const commands = collectEditorCommands(request.editor, {});
    setBaseCommands(commands);
    setRecentIds(loadRecentEditorCommands());
    let active = true;
    void lookupEditorKeybindings(commands.map((command) => command.id))
      .then((labels) => {
        if (active) {
          setKeybindings(labels);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [request]);
  useEffect(() => {
    if (!request) {
      return;
    }
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !paletteRef.current?.contains(event.target)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [request, onClose]);
  if (!request) {
    return null;
  }
  const commands = baseCommands.map((command) => ({
    ...command,
    keybinding: keybindings[command.id] ?? command.keybinding,
  }));
  const groups = commandGroups(commands, query, recentIds);
  const visible = groups.flatMap((group) => group.items);
  const activeIndex =
    visible.length === 0 ? -1 : Math.min(Math.max(selectedIndex, 0), visible.length - 1);
  const activeCommand = activeIndex >= 0 ? visible[activeIndex] : undefined;
  const runCommand = (command: EditorCommandPaletteItem) => {
    if (command.id === COMMAND_PALETTE_ACTION_ID) {
      return;
    }
    rememberEditorCommand(command.id);
    onClose();
    const action = request.editor.getAction(command.id);
    request.editor.focus();
    if (action) {
      void action.run();
    }
  };
  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((index) => Math.min(index + 1, Math.max(0, visible.length - 1)));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === 'Enter' && activeCommand) {
      event.preventDefault();
      runCommand(activeCommand);
    }
  };
  const popup = (
    <div
      ref={paletteRef}
      role="dialog"
      aria-label="Command Palette"
      data-testid="editor-command-palette"
      data-modal="true"
      className="fixed top-[12vh] left-1/2 z-[110] flex max-h-[min(520px,70vh)] w-[min(680px,calc(100vw-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl ring-1 ring-black/5"
    >
      <div className="shrink-0 border-border/70 border-b p-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={onInputKeyDown}
            placeholder="Type a command or search…"
            aria-label="Search commands"
            className="h-9 pl-8 font-sans text-sm"
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1" role="listbox" aria-label="Commands">
        {visible.length === 0 ? (
          <CommandPaletteEmpty query={query} />
        ) : (
          renderGroups(groups, activeIndex, setSelectedIndex, runCommand)
        )}
      </div>
    </div>
  );
  return createPortal(popup, document.body);
}

function renderGroups(
  groups: CommandGroup[],
  activeIndex: number,
  onSelect: (index: number) => void,
  onRun: (command: EditorCommandPaletteItem) => void,
) {
  let index = 0;
  return groups.map((group) => (
    <div key={group.label ?? 'commands'}>
      {group.label ? (
        <div className="px-2 py-1 font-medium text-muted-foreground text-xs">{group.label}</div>
      ) : null}
      {group.items.map((command) => {
        const currentIndex = index;
        index += 1;
        return (
          <CommandPaletteRow
            key={command.id}
            command={command}
            selected={currentIndex === activeIndex}
            onSelect={() => {
              onSelect(currentIndex);
            }}
            onRun={() => {
              onRun(command);
            }}
          />
        );
      })}
    </div>
  ));
}

interface CommandPaletteRowProps {
  command: EditorCommandPaletteItem;
  selected: boolean;
  onSelect: () => void;
  onRun: () => void;
}

function CommandPaletteRow({ command, selected, onSelect, onRun }: CommandPaletteRowProps) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) {
      ref.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);
  return (
    <button
      ref={ref}
      type="button"
      role="option"
      aria-selected={selected}
      title={command.description || undefined}
      data-testid="command-palette-item"
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none',
        selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
      )}
      onMouseEnter={onSelect}
      onClick={onRun}
    >
      <span className="min-w-0 flex-1 truncate">{command.label}</span>
      {command.keybinding ? (
        <Kbd className="h-4 min-w-0 shrink-0 px-1 font-mono text-[10px]">{command.keybinding}</Kbd>
      ) : null}
    </button>
  );
}

function CommandPaletteEmpty({ query }: { query: string }) {
  return (
    <div className="flex min-h-24 flex-col items-center justify-center gap-1 p-4 text-center text-muted-foreground text-xs">
      <span>No commands found.</span>
      {query.trim().length > 0 ? <span>Try a different search.</span> : null}
    </div>
  );
}

function commandGroups(
  commands: EditorCommandPaletteItem[],
  query: string,
  recentIds: string[],
): CommandGroup[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    const recent = recentIds
      .map((id) => commands.find((command) => command.id === id))
      .filter((command): command is EditorCommandPaletteItem => command !== undefined);
    const recentSet = new Set(recent.map((command) => command.id));
    const others = commands
      .filter((command) => !recentSet.has(command.id))
      .sort((left, right) => left.label.localeCompare(right.label));
    const groups: CommandGroup[] = [];
    if (recent.length > 0) {
      groups.push({ label: 'Recently used', items: recent });
    }
    if (others.length > 0) {
      groups.push({ label: recent.length > 0 ? 'Other commands' : null, items: others });
    }
    return groups;
  }
  const matches = commands
    .filter((command) => {
      const haystack = `${command.label} ${command.alias} ${command.description} ${command.id}`;
      return haystack.toLowerCase().includes(normalized);
    })
    .sort((left, right) => matchScore(left, normalized) - matchScore(right, normalized));
  return matches.length > 0 ? [{ label: null, items: matches }] : [];
}

function matchScore(command: EditorCommandPaletteItem, query: string): number {
  const label = command.label.toLowerCase();
  if (label.startsWith(query)) {
    return 0;
  }
  if (label.includes(query)) {
    return 1;
  }
  return 2;
}
