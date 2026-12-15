import { EllipsisIcon, GlobeIcon, PanelRightIcon, XIcon } from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import { useActiveOrgStore } from '@/entities/org-machine';
import { setActiveThreadId, useThreadStore } from '@/entities/thread';
import { useAgentsDisplayStore, useDeskStore } from '@/features/desk';
import { type IdeTab, pathForIdeTab, useIdeGroup, useIdeStore, useIdeTabs } from '@/features/ide';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/shared/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { SidebarTrigger } from '@/shared/ui/sidebar';
import { ideDrag, setIdeDrag, takeIdeDrag } from '../model/ide-dnd';
import { GroupMenuItems } from './group-menu-items';
import { TabIcon, useTabLabel } from './tab-meta';
import { useTabFlip } from './use-tab-flip';

export function IdeGroupTabs({
  groupId,
  leading = false,
  trailing = false,
}: {
  groupId: string;
  leading?: boolean;
  trailing?: boolean;
}) {
  const group = useIdeGroup(groupId);
  const ws = useIdeTabs();
  const navigate = useNavigate();
  const { projectId: routeProjectId } = useParams();
  const urlOrgId = useOrgId();
  const storeOrgId = useActiveOrgStore((state) => state.orgId);
  const orgId = urlOrgId ?? storeOrgId ?? '';
  const { openDesk } = useStudioNavigation();
  const inspectorOpen = useDeskStore((state) => state.inspectorOpen);
  const activeRef = useRef<HTMLDivElement | null>(null);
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
    if (!el) {
      return;
    }
    const viewport = el.closest('[data-slot="scroll-area-viewport"]');
    if (!(viewport instanceof HTMLElement)) {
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
  const hasActiveTab = ws.tabs.some((t) => t.id === ws.activeId);
  const tabProjectId =
    tabs.find((tab) => tab.id === activeId)?.projectId ?? tabs[0]?.projectId ?? null;
  const tabRealProjectId = tabProjectId && tabProjectId !== orgId ? tabProjectId : null;
  const previewProjectId =
    routeProjectId && routeProjectId !== orgId ? routeProjectId : tabRealProjectId;
  return (
    <div
      role="tablist"
      className="flex h-10 shrink-0 items-center gap-1 pr-2 pl-3"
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
      <ScrollArea className="min-w-0 flex-1">
        <div ref={tabsBoxRef} className="flex items-center gap-1">
          {tabs.map((tab) => (
            <IdeTabView
              key={tab.id}
              tab={tab}
              groupId={groupId}
              isActive={tab.id === activeId}
              scrollRef={activeRef}
              isHover={hoverId === tab.id}
              onDragOverTab={handleDragOverTab}
              onSelect={() => handleSelect(tab)}
              onClose={() => handleCloseTab(tab.id)}
              menu={
                <GroupMenuItems
                  groupId={groupId}
                  targetTabId={tab.id}
                  onCloseTab={handleCloseTab}
                  onCloseGroup={handleCloseGroup}
                  onCloseAll={handleCloseAll}
                />
              }
            />
          ))}
        </div>
      </ScrollArea>
      <Button
        variant="ghost"
        size="icon-sm"
        data-testid="open-preview"
        title="Open preview"
        aria-label="Open preview"
        disabled={!previewProjectId}
        className="shrink-0"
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
      <DropdownMenu>
        <DropdownMenuTrigger
          data-testid="ide-group-menu"
          title="Editor group options"
          aria-label="Editor group options"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <EllipsisIcon className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <GroupMenuItems
            groupId={groupId}
            targetTabId={activeId}
            onCloseTab={handleCloseTab}
            onCloseGroup={handleCloseGroup}
            onCloseAll={handleCloseAll}
          />
        </DropdownMenuContent>
      </DropdownMenu>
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
  function handleSelect(tab: (typeof tabs)[number]) {
    useIdeStore.getState().setActive(tab.id);
    if (tab.threadId) {
      const thread = useThreadStore.getState().byId(tab.threadId);
      const currentAgentId = thread?.agentId ?? tab.agentId;
      if (useDeskStore.getState().focusedThreadId !== tab.threadId) {
        useDeskStore.getState().setFocusedThreadId(tab.threadId);
      }
      if (currentAgentId) {
        setActiveThreadId(currentAgentId, tab.threadId);
      }
    }
    const path = pathForIdeTab(orgId, tab.projectId, tab);
    if (path) {
      void navigate(path);
    }
  }
  function handleCloseTab(tabId: string) {
    const before = useIdeStore.getState().workspace;
    const closing = before.tabs.find((tab) => tab.id === tabId) ?? null;
    const closingActive = before.activeId === tabId;
    useIdeStore.getState().closeTab(tabId);
    if (!closingActive) {
      return;
    }
    const after = useIdeStore.getState().workspace;
    if (after.tabs.length === 0) {
      if (closing?.kind === 'thread' && closing.agentId) {
        useAgentsDisplayStore.getState().expand(closing.agentId);
      }
      openDesk();
      return;
    }
    const next = after.tabs.find((t) => t.id === after.activeId);
    if (next) {
      handleSelect(next);
    }
  }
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
function IdeTabView({
  tab,
  groupId,
  isActive,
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
  scrollRef: RefObject<HTMLDivElement | null>;
  isHover: boolean;
  onDragOverTab: (tabId: string, cursorAfter: boolean) => void;
  onSelect: () => void;
  onClose: () => void;
  menu: ReactNode;
}) {
  const selected = isActive;
  const label = useTabLabel(tab);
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
              'group/tab relative flex max-w-52 shrink-0 animate-tab-enter items-center rounded-md p-0.5 pl-2 text-[0.74rem] transition-colors duration-150',
              selected
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              isHover && 'ring-1 ring-ring',
            )}
          >
            <button
              type="button"
              className="relative flex min-w-0 flex-1 items-center gap-1.5 truncate"
              title={label}
              onClick={onSelect}
            >
              <TabIcon tab={tab} />
              {tab.kind === 'file' && tab.dirty ? (
                <span className="size-1.5 shrink-0 rounded-full bg-live" title="Unsaved" />
              ) : null}
              <span className="truncate leading-3">{label}</span>
            </button>
            <button
              type="button"
              data-testid={`ide-close-${tab.id}`}
              className={cn(
                'flex size-5 items-center justify-center rounded-sm text-muted-foreground transition-opacity duration-150 hover:bg-background/30 hover:text-foreground',
                selected ? 'opacity-100' : 'opacity-0 group-hover/tab:opacity-100',
              )}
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
