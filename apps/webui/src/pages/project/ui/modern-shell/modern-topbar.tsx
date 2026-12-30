import { PanelRightIcon } from 'lucide-react';
import {
  type IdeSplitNode,
  isHomeWorkspace,
  lastGroupOfLayout,
  useIdeStore,
  useIdeTabNavigation,
  useIdeTabs,
} from '@/features/ide';
import { isMacDesktopShell } from '@/features/pwa/model/pwa';
import { OrgHeader } from '@/features/switch-org';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { SidebarTrigger, useSidebar } from '@/shared/ui/sidebar';
import { IdeGroupMenu, IdeGroupTabs, MobileTabSwitcher } from '@/widgets/ide-tabs';
import './modern-shell.css';

const TOPBAR_DIVIDER_PAD = 6;

export function ModernTopbar({
  supportsInspector,
  inspectorVisible,
  onToggleInspector,
}: {
  supportsInspector: boolean;
  inspectorVisible: boolean;
  onToggleInspector: () => void;
}) {
  const workspace = useIdeTabs();
  const { isMobile } = useSidebar();
  const { closeTab } = useIdeTabNavigation();
  const { openDesk } = useStudioNavigation();
  const activeGroupId = workspace.activeGroupId ?? workspace.groups[0]?.id ?? null;
  const activeGroup = activeGroupId
    ? (workspace.groups.find((group) => group.id === activeGroupId) ?? null)
    : null;
  const trailingGroupId = workspace.layout
    ? lastGroupOfLayout(workspace.layout)
    : (activeGroupId ?? null);
  const trailingGroup =
    workspace.groups.find((group) => group.id === trailingGroupId) ?? activeGroup;
  let tabs = <div className="flex-1" />;
  if (workspace.layout) {
    tabs = <TopbarTabTree node={workspace.layout} trailing />;
  } else if (activeGroup) {
    tabs = <IdeGroupTabs key={activeGroup.id} groupId={activeGroup.id} showGroupMenu={false} />;
  }
  const closeGroup = (groupId: string) => {
    useIdeStore.getState().closeGroup(groupId);
    if (isHomeWorkspace(useIdeStore.getState().workspace)) {
      openDesk();
    }
  };
  const closeAll = () => {
    useIdeStore.getState().closeAll();
    openDesk();
  };
  const actionButtons = supportsInspector ? (
    <Button
      variant="ghost"
      size="icon-sm"
      data-testid="toggle-inspector"
      title={inspectorVisible ? 'Hide inspector' : 'Show inspector'}
      aria-pressed={inspectorVisible}
      className={cn(
        'modern-inspector-toggle text-muted-foreground',
        inspectorVisible && 'bg-muted text-foreground',
      )}
      onClick={onToggleInspector}
    >
      <PanelRightIcon />
      <span className="sr-only">{inspectorVisible ? 'Hide inspector' : 'Show inspector'}</span>
    </Button>
  ) : null;
  if (isMobile) {
    return (
      <header
        className="modern-topbar modern-topbar-mobile"
        data-testid="modern-topbar"
        data-window-drag-region=""
      >
        <div className="modern-topbar-left">
          <SidebarTrigger className="modern-sidebar-toggle text-muted-foreground" />
        </div>
        <div className="modern-mobile-tab">
          <MobileTabSwitcher groupId={activeGroupId} />
        </div>
        <div className="modern-topbar-actions">{actionButtons}</div>
      </header>
    );
  }
  return (
    <header className="modern-topbar" data-testid="modern-topbar" data-window-drag-region="">
      <div className="modern-topbar-left">
        <OrgHeader
          topbar
          className="modern-org"
          avatarClassName={isMacDesktopShell() ? 'size-6 text-[11px]' : undefined}
        />
        <SidebarTrigger className="modern-sidebar-toggle text-muted-foreground" />
      </div>
      <div className="modern-tabbar">{tabs}</div>
      <div className="modern-topbar-actions">
        {trailingGroup ? (
          <IdeGroupMenu
            groupId={trailingGroup.id}
            targetTabId={trailingGroup.activeId}
            onCloseTab={closeTab}
            onCloseGroup={() => closeGroup(trailingGroup.id)}
            onCloseAll={closeAll}
          />
        ) : null}
        {actionButtons}
      </div>
    </header>
  );
}

function TopbarTabTree({
  node,
  trailing = false,
  padLeft = false,
  padRight = false,
}: {
  node: IdeSplitNode;
  trailing?: boolean;
  padLeft?: boolean;
  padRight?: boolean;
}) {
  if (node.kind === 'group') {
    const paddingLeft = padLeft ? TOPBAR_DIVIDER_PAD : undefined;
    let paddingRight: string | number | undefined;
    if (trailing && padRight) {
      paddingRight = `calc(var(--modern-tabbar-actions-pad, 62px) + ${TOPBAR_DIVIDER_PAD}px)`;
    } else if (trailing) {
      paddingRight = 'var(--modern-tabbar-actions-pad, 62px)';
    } else if (padRight) {
      paddingRight = TOPBAR_DIVIDER_PAD;
    }
    return (
      <div
        className="flex h-full min-h-0 min-w-0 flex-1 items-stretch"
        style={{ paddingLeft, paddingRight }}
        data-testid={`ide-topbar-group-${node.groupId}`}
      >
        <IdeGroupTabs key={node.groupId} groupId={node.groupId} showGroupMenu={!trailing} />
      </div>
    );
  }
  const column = node.orientation === 'column';
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 items-stretch">
      <div
        className="flex min-h-0 min-w-0 items-stretch"
        style={column ? { flex: '1 1 0%' } : { width: `${node.ratio * 100}%`, flex: 'none' }}
      >
        <TopbarTabTree node={node.first} padLeft={padLeft} padRight />
      </div>
      <div
        aria-hidden="true"
        className={cn(
          'shrink-0 bg-border/70',
          column ? 'h-4 w-px self-center' : 'my-2 w-px self-stretch',
        )}
      />
      <div className="flex min-h-0 min-w-0 flex-1 items-stretch">
        <TopbarTabTree node={node.second} trailing={trailing} padLeft padRight={padRight} />
      </div>
    </div>
  );
}
