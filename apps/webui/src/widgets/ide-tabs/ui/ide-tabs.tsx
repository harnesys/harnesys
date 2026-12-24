import { EllipsisIcon, GlobeIcon, PanelRightIcon, XIcon } from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useParams } from 'react-router';
import { useDeskStore } from '@/features/desk';
import {
  type IdeTab,
  useIdeGroup,
  useIdeStore,
  useIdeTabNavigation,
  useIdeTabs,
} from '@/features/ide';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/shared/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { SidebarTrigger } from '@/shared/ui/sidebar';
import { ideDrag, setIdeDrag, takeIdeDrag } from '../model/ide-dnd';
import { GroupMenuItems } from './group-menu-items';
import { TabActivityDot, TabIcon, useTabLabel } from './tab-meta';
import { useTabFlip } from './use-tab-flip';

export function IdeGroupTabs({
  groupId,
  leading = false,
  trailing = false,
  showPreview = true,
  showGroupMenu = true,
}: {
  groupId: string;
  leading?: boolean;
  trailing?: boolean;
  showPreview?: boolean;
  showGroupMenu?: boolean;
}) {
  const group = useIdeGroup(groupId);
  const ws = useIdeTabs();
  const { projectId: routeProjectId } = useParams();
  const { orgId, selectTab, closeTab } = useIdeTabNavigation();
  const { openDesk } = useStudioNavigation();
  const inspectorOpen = useDeskStore((state) => state.inspectorOpen);
  const activeRef = useRef<HTMLDivElement | null>(null);
  const tabsViewportRef = useRef<HTMLDivElement | null>(null);
  const tabsBoxRef = useRef<HTMLDivElement | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const captureFlip = useTabFlip(tabsBoxRef, group ? group.tabIds.join('|') : '');
  const tabs = group
    ? group.tabIds
        .map((id) => ws.tabs.find((t) => t.id === id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
    : [];
  useLayoutEffect(() => {
    const el = activeRef.current;
    const viewport = tabsViewportRef.current;
    if (!el || !viewport) {
      return;
    }
    const box = el.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    if (box.left < view.left || box.right > view.right) {
      el.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
    }
  }, []);
  useEffect(() => {
    const clear = () => {
      setHoverId(null);
    };
    window.addEventListener('dragend', clear);
    return () => window.removeEventListener('dragend', clear);
  }, []);
  if (!group) {
    return null;
  }
  const activeId = group.activeId;
  const activeGroupId = ws.activeGroupId ?? ws.groups[0]?.id ?? null;
  const groupActive = activeGroupId === groupId;
  const hasActiveTab = ws.tabs.some((t) => t.id === ws.activeId);
  const tabProjectId =
    tabs.find((tab) => tab.id === activeId)?.projectId ?? tabs[0]?.projectId ?? null;
  const previewProjectId = routeProjectId ?? tabProjectId ?? orgId;
  return (
    <div
      role="tablist"
      className="flex h-10 shrink-0 items-center gap-1 pr-1 pl-2 sm:pr-2 sm:pl-3"
      data-group-active={groupActive ? 'true' : 'false'}
      data-testid={`ide-group-tabs-${groupId}`}
      onDragOver={(e) => {
        if (!ideDrag()) {
          return;
        }
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        const drag = takeIdeDrag();
        if (!drag) {
          return;
        }
        useIdeStore.getState().moveTab(drag.tabId, groupId, null);
      }}
    >
      {leading ? <SidebarTrigger className="mr-1 shrink-0" /> : null}
      <div
        ref={tabsViewportRef}
        className="scrollbar-none flex min-w-0 flex-1 touch-pan-x items-center gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain"
      >
        <div ref={tabsBoxRef} className="flex w-max items-center gap-1">
          {tabs.map((tab) => (
            <IdeTabView
              key={tab.id}
              tab={tab}
              groupId={groupId}
              isActive={tab.id === activeId}
              isGroupActive={groupActive}
              scrollRef={activeRef}
              isHover={hoverId === tab.id}
              onDragOverTab={handleDragOverTab}
              onSelect={() => selectTab(tab)}
              onClose={() => closeTab(tab.id)}
              menu={
                <GroupMenuItems
                  groupId={groupId}
                  targetTabId={tab.id}
                  onCloseTab={closeTab}
                  onCloseGroup={handleCloseGroup}
                  onCloseAll={handleCloseAll}
                />
              }
            />
          ))}
        </div>
      </div>
      {showGroupMenu ? (
        <IdeGroupMenu
          groupId={groupId}
          targetTabId={activeId}
          onCloseTab={closeTab}
          onCloseGroup={handleCloseGroup}
          onCloseAll={handleCloseAll}
        />
      ) : null}
      {showPreview ? (
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="open-preview"
          title="Open preview"
          aria-label="Open preview"
          disabled={!previewProjectId}
          className="shrink-0 text-muted-foreground"
          onClick={() => {
            if (!previewProjectId) {
              return;
            }
            useIdeStore.getState().openPreview(previewProjectId);
            openDesk();
          }}
        >
          <GlobeIcon />
        </Button>
      ) : null}
      {trailing ? (
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="toggle-inspector"
          title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
          aria-pressed={inspectorOpen}
          disabled={!hasActiveTab}
          className={cn('shrink-0', inspectorOpen && 'bg-muted text-foreground')}
          onClick={() => useDeskStore.getState().toggleInspector()}
        >
          <PanelRightIcon />
          <span className="sr-only">{inspectorOpen ? 'Hide inspector' : 'Show inspector'}</span>
        </Button>
      ) : null}
    </div>
  );
  function handleCloseAll() {
    useIdeStore.getState().closeAll();
    openDesk();
  }
  function handleCloseGroup() {
    useIdeStore.getState().closeGroup(groupId);
    if (useIdeStore.getState().workspace.tabs.length === 0) {
      openDesk();
    }
  }
  function handleDragOverTab(targetId: string, cursorAfter: boolean) {
    const drag = ideDrag();
    if (!drag) {
      return;
    }
    setHoverId(targetId);
    if (drag.tabId === targetId) {
      return;
    }
    const { reorderTab, moveTab } = useIdeStore.getState();
    const draggedIdx = tabs.findIndex((t) => t.id === drag.tabId);
    const targetIdx = tabs.findIndex((t) => t.id === targetId);
    if (draggedIdx === -1 || targetIdx === -1) {
      captureFlip();
      moveTab(drag.tabId, groupId, targetId, cursorAfter);
      return;
    }
    const moveAfter = draggedIdx < targetIdx && cursorAfter;
    const moveBefore = draggedIdx > targetIdx && !cursorAfter;
    if (!moveAfter && !moveBefore) {
      return;
    }
    captureFlip();
    reorderTab(drag.tabId, targetId, moveAfter);
  }
}
export function IdeGroupMenu({
  groupId,
  targetTabId,
  onCloseTab,
  onCloseGroup,
  onCloseAll,
}: {
  groupId: string;
  targetTabId: string | null;
  onCloseTab: (tabId: string) => void;
  onCloseGroup: () => void;
  onCloseAll: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-testid="ide-group-menu"
            title="Editor group options"
            aria-label="Editor group options"
            className="shrink-0 text-muted-foreground"
          >
            <EllipsisIcon />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-44">
        <GroupMenuItems
          groupId={groupId}
          targetTabId={targetTabId}
          onCloseTab={onCloseTab}
          onCloseGroup={onCloseGroup}
          onCloseAll={onCloseAll}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function IdeTabView({
  tab,
  groupId,
  isActive,
  isGroupActive,
  scrollRef,
  isHover,
  onDragOverTab,
  onSelect,
  onClose,
  menu,
}: {
  tab: IdeTab;
  groupId: string;
  isActive: boolean;
  isGroupActive: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  isHover: boolean;
  onDragOverTab: (tabId: string, cursorAfter: boolean) => void;
  onSelect: () => void;
  onClose: () => void;
  menu: ReactNode;
}) {
  const selected = isActive;
  const label = useTabLabel(tab);
  const selectedClass = isGroupActive
    ? 'bg-muted text-foreground'
    : 'bg-muted/35 text-muted-foreground hover:bg-muted/55 hover:text-foreground';
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div
            ref={selected ? scrollRef : null}
            role="tab"
            tabIndex={0}
            data-testid={`ide-tab-${tab.id}`}
            data-tab-id={tab.id}
            data-selected={selected ? 'true' : 'false'}
            draggable
            onDragStart={(e) => {
              setIdeDrag({ tabId: tab.id, fromGroupId: groupId });
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', tab.id);
            }}
            onDragEnd={() => setIdeDrag(null)}
            onDragOver={(e) => {
              const drag = ideDrag();
              if (!drag) {
                return;
              }
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              onDragOverTab(tab.id, e.clientX > rect.left + rect.width / 2);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              takeIdeDrag();
            }}
            className={cn(
              'group/tab relative flex max-w-48 shrink-0 animate-tab-enter items-center rounded-md py-0.5 pr-3 pl-2 text-[0.74rem] transition-colors duration-150 sm:max-w-56',
              selected
                ? selectedClass
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              isHover && 'ring-1 ring-ring',
            )}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none invisible flex min-w-0 select-none items-center gap-1.5 whitespace-nowrap"
            >
              <span className="size-[18px] shrink-0" />
              {tab.kind === 'file' && tab.dirty ? <span className="size-1.5 shrink-0" /> : null}
              <TabActivityDot tab={tab} />
              <span className="leading-3">{label}</span>
            </span>
            <button
              type="button"
              className="absolute inset-0 flex min-w-0 items-center gap-1.5 truncate pr-3 pl-2 transition-[padding] duration-150 group-hover/tab:pr-5 has-[+button:focus-visible]:pr-5 max-md:pr-5"
              title={label}
              onClick={onSelect}
            >
              <span
                data-tab-icon=""
                className="flex size-[18px] shrink-0 items-center justify-center"
              >
                <TabIcon tab={tab} />
              </span>
              {tab.kind === 'file' && tab.dirty ? (
                <span className="size-1.5 shrink-0 rounded-full bg-live" title="Unsaved" />
              ) : null}
              <TabActivityDot tab={tab} />
              <span className="min-w-0 flex-1 truncate leading-3">{label}</span>
            </button>
            <button
              type="button"
              data-testid={`ide-close-${tab.id}`}
              className="pointer-events-none absolute top-1/2 right-1 flex size-5 shrink-0 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity duration-150 hover:bg-background/30 hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 max-md:pointer-events-auto max-md:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Close tab"
            >
              <XIcon className="size-3" />
            </button>
          </div>
        }
      />
      <ContextMenuContent onClick={(event) => event.stopPropagation()}>{menu}</ContextMenuContent>
    </ContextMenu>
  );
}
