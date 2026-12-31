import { ChevronRightIcon, Loader2Icon } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/utils';
import type { BranchAction, BranchActionGroup, BranchActionId } from '../model/branch-actions';

const PANEL_WIDTH = 312;
const PANEL_MARGIN = 8;
const PANEL_GAP = 4;

export interface BranchSubmenuProps {
  anchor: DOMRect;
  groups: BranchActionGroup[];
  pendingActionId?: BranchActionId | null;
  onSelect: (action: BranchAction) => void;
  resolveSubmenu?: (action: BranchAction) => BranchActionGroup[] | null;
  onClose: () => void;
  level?: number;
}

export function BranchSubmenu({
  anchor,
  groups,
  pendingActionId,
  onSelect,
  resolveSubmenu,
  onClose,
  level = 0,
}: BranchSubmenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [nested, setNested] = useState<{
    id: BranchActionId;
    anchor: DOMRect;
    groups: BranchActionGroup[];
  } | null>(null);
  const style = useMemo(() => panelPosition(anchor, groups), [anchor, groups]);
  useEffect(() => {
    const focusRoot = () => {
      const first = rootRef.current?.querySelector<HTMLButtonElement>(
        '[data-git-menu-item]:not(:disabled)',
      );
      first?.focus();
    };
    const id = requestAnimationFrame(focusRoot);
    return () => cancelAnimationFrame(id);
  }, []);
  const moveFocus = (direction: 1 | -1) => {
    const items = [
      ...(rootRef.current?.querySelectorAll<HTMLButtonElement>(
        '[data-git-menu-item]:not(:disabled)',
      ) ?? []),
    ];
    if (items.length === 0) {
      return;
    }
    const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex: number;
    if (activeIndex < 0) {
      nextIndex = direction > 0 ? 0 : items.length - 1;
    } else {
      nextIndex = (activeIndex + direction + items.length) % items.length;
    }
    items[nextIndex]?.focus();
  };
  const keyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      moveFocus(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      moveFocus(-1);
      return;
    }
    if (event.key === 'Escape' || event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'ArrowRight') {
      const active = document.activeElement as HTMLButtonElement | null;
      if (active?.dataset.submenuTrigger === 'true') {
        event.preventDefault();
        event.stopPropagation();
        active.click();
      }
    }
  };
  return createPortal(
    <div
      ref={rootRef}
      data-git-submenu-root="true"
      role="menu"
      className="fixed z-[70] flex max-h-[min(30rem,var(--available-height,30rem))] flex-col overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-lg outline-none ring-1 ring-foreground/10"
      style={style}
      onKeyDown={keyboard}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {groups
        .filter((group) => group.items.length > 0)
        .map((group, groupIndex) => (
          <div key={`${level}-group-${groupIndex}`} className="flex flex-col">
            {groupIndex > 0 ? <div className="my-1 h-px bg-border/60" /> : null}
            {group.items.map((action) => (
              <button
                key={action.id}
                type="button"
                role="menuitem"
                data-git-menu-item="true"
                data-submenu-trigger={action.submenu ? 'true' : undefined}
                disabled={action.disabled === true}
                aria-disabled={action.disabled === true || undefined}
                title={action.reason ?? action.label}
                onClick={(event) => {
                  if (action.submenu && resolveSubmenu) {
                    const submenuGroups = resolveSubmenu(action);
                    if (submenuGroups) {
                      setNested({
                        id: action.id,
                        anchor: event.currentTarget.getBoundingClientRect(),
                        groups: submenuGroups,
                      });
                    }
                    return;
                  }
                  setNested(null);
                  onSelect(action);
                }}
                onFocus={() => {
                  if (nested && nested.id !== action.id) {
                    setNested(null);
                  }
                }}
                onPointerEnter={() => {
                  if (nested && nested.id !== action.id) {
                    setNested(null);
                  }
                }}
                className={cn(
                  'flex min-h-7 w-full shrink-0 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] outline-none transition-colors',
                  'hover:bg-muted/60 focus:bg-muted/70 focus-visible:bg-muted/70',
                  action.danger && 'text-destructive',
                  action.disabled === true && 'cursor-not-allowed opacity-50 hover:bg-transparent',
                )}
              >
                <span className="min-w-0 flex-1 break-words">{action.label}</span>
                {pendingActionId === action.id ? (
                  <Loader2Icon className="size-3 shrink-0 animate-spin" />
                ) : null}
                {action.submenu ? (
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                ) : null}
              </button>
            ))}
          </div>
        ))}
      {nested ? (
        <BranchSubmenu
          key={`${level}-${nested.id}`}
          anchor={nested.anchor}
          groups={nested.groups}
          onSelect={(action) => {
            setNested(null);
            onSelect(action);
          }}
          onClose={() => setNested(null)}
          level={level + 1}
        />
      ) : null}
    </div>,
    document.body,
  );
}

function panelPosition(anchor: DOMRect, groups: BranchActionGroup[]): CSSProperties {
  const itemCount = groups.reduce((total, group) => total + group.items.length, 0);
  const separators = Math.max(0, groups.filter((group) => group.items.length > 0).length - 1);
  const estimatedHeight = Math.min(480, itemCount * 26 + separators * 9 + 10);
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  let left = anchor.right + PANEL_GAP;
  if (left + PANEL_WIDTH > viewportWidth - PANEL_MARGIN) {
    const alternative = anchor.left - PANEL_WIDTH - PANEL_GAP;
    left =
      alternative >= PANEL_MARGIN
        ? alternative
        : Math.max(PANEL_MARGIN, viewportWidth - PANEL_WIDTH - PANEL_MARGIN);
  }
  let top = anchor.top - 4;
  const maxTop = Math.max(PANEL_MARGIN, viewportHeight - estimatedHeight - PANEL_MARGIN);
  top = Math.max(PANEL_MARGIN, Math.min(top, maxTop));
  return {
    left,
    top,
    width: PANEL_WIDTH,
    maxHeight: `calc(100vh - ${top}px - ${PANEL_MARGIN}px)`,
  };
}
