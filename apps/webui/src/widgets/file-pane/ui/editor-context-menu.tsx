import { ChevronRightIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/utils';
import { Kbd } from '@/shared/ui/kbd';
import {
  buildEditorContextMenu,
  type EditorKeybindings,
  type EditorMenuAction,
  type EditorMenuSection,
  flattenMenuItemIds,
  isCommandPaletteItem,
  lookupEditorKeybindings,
} from '../model/editor-commands';
import type { EditorCommandPaletteTrigger, EditorContextMenuTrigger } from './monaco-editor-menu';

const MENU_WIDTH = 236;

interface EditorContextMenuProps {
  request: EditorContextMenuTrigger | null;
  onClose: () => void;
  onCommandPalette: (trigger: EditorCommandPaletteTrigger) => void;
}

export function EditorContextMenu({ request, onClose, onCommandPalette }: EditorContextMenuProps) {
  const [keybindings, setKeybindings] = useState<EditorKeybindings>({});
  const [submenuId, setSubmenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setSubmenuId(null);
    if (!request) {
      setKeybindings({});
      return;
    }
    const readOnly = request.editor.getOption(request.monaco.editor.EditorOption.readOnly);
    const initial = buildEditorContextMenu(request.editor, {}, readOnly);
    const ids = flattenMenuItemIds(initial);
    let active = true;
    void lookupEditorKeybindings(ids)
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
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
  const readOnly = request.editor.getOption(request.monaco.editor.EditorOption.readOnly);
  const sections = buildEditorContextMenu(request.editor, keybindings, readOnly);
  const layout = contextMenuLayout(request.anchor);
  const submenuOnLeft = request.anchor.x > window.innerWidth - 520;
  const runAction = (action: EditorMenuAction) => {
    onClose();
    if (isCommandPaletteItem(action)) {
      onCommandPalette({ monaco: request.monaco, editor: request.editor });
      return;
    }
    const editorAction = request.editor.getAction(action.id);
    request.editor.focus();
    if (editorAction) {
      void editorAction.run();
    }
  };
  const popup = (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Editor context menu"
      data-testid="editor-context-menu"
      className="fixed z-[110] overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
      style={layout}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      {sections.map((section, sectionIndex) => (
        <MenuSection
          key={section.items[0]?.id ?? sectionIndex}
          section={section}
          sectionIndex={sectionIndex}
          submenuId={submenuId}
          submenuOnLeft={submenuOnLeft}
          onSubmenu={setSubmenuId}
          onRun={runAction}
        />
      ))}
    </div>
  );
  return createPortal(popup, document.body);
}

interface MenuSectionProps {
  section: EditorMenuSection;
  sectionIndex: number;
  submenuId: string | null;
  submenuOnLeft: boolean;
  onSubmenu: (id: string | null) => void;
  onRun: (action: EditorMenuAction) => void;
}

function MenuSection({
  section,
  sectionIndex,
  submenuId,
  submenuOnLeft,
  onSubmenu,
  onRun,
}: MenuSectionProps) {
  return (
    <>
      {sectionIndex > 0 ? <div className="my-1 h-px bg-border/70" /> : null}
      {section.items.map((action) => (
        <MenuRow
          key={action.id}
          action={action}
          open={submenuId === action.id}
          submenuOnLeft={submenuOnLeft}
          onSubmenu={onSubmenu}
          onRun={onRun}
        />
      ))}
    </>
  );
}

interface MenuRowProps {
  action: EditorMenuAction;
  open: boolean;
  submenuOnLeft: boolean;
  onSubmenu: (id: string | null) => void;
  onRun: (action: EditorMenuAction) => void;
}

function MenuRow({ action, open, submenuOnLeft, onSubmenu, onRun }: MenuRowProps) {
  const hasChildren = (action.children?.length ?? 0) > 0;
  let trailing: ReactNode = null;
  if (hasChildren) {
    trailing = <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />;
  } else if (action.keybinding) {
    trailing = (
      <Kbd className="h-4 min-w-0 shrink-0 px-1 font-mono text-[10px]">{action.keybinding}</Kbd>
    );
  }
  return (
    <div className="relative">
      <button
        type="button"
        role="menuitem"
        aria-haspopup={hasChildren ? 'menu' : undefined}
        aria-expanded={hasChildren ? open : undefined}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
        onMouseEnter={() => {
          onSubmenu(hasChildren ? action.id : null);
        }}
        onClick={() => {
          if (hasChildren) {
            onSubmenu(open ? null : action.id);
            return;
          }
          onRun(action);
        }}
      >
        <span className="min-w-0 flex-1 truncate">{action.label}</span>
        {trailing}
      </button>
      {hasChildren && open && action.children ? (
        <div
          role="menu"
          className={cn(
            'absolute top-0 z-10 w-56 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10',
            submenuOnLeft ? 'right-full mr-1' : 'left-full ml-1',
          )}
          onMouseEnter={() => {
            onSubmenu(action.id);
          }}
        >
          {action.children.map((child) => (
            <button
              key={child.id}
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
              onClick={() => {
                onRun(child);
              }}
            >
              <span className="min-w-0 flex-1 truncate">{child.label}</span>
              {child.keybinding ? (
                <Kbd className="h-4 min-w-0 shrink-0 px-1 font-mono text-[10px]">
                  {child.keybinding}
                </Kbd>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function contextMenuLayout(anchor: { x: number; y: number }): {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
} {
  const maxHeight = Math.min(480, window.innerHeight - 16);
  const left = Math.max(8, Math.min(anchor.x, window.innerWidth - MENU_WIDTH - 8));
  const top = Math.max(8, Math.min(anchor.y, window.innerHeight - maxHeight - 8));
  return { left, top, width: MENU_WIDTH, maxHeight };
}
