import { PanelRightIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useIdeTabs } from '@/features/ide';
import { isMacDesktopShell } from '@/features/pwa/model/pwa';
import { OrgHeader } from '@/features/switch-org';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { SidebarTrigger } from '@/shared/ui/sidebar';
import { IdeGroupTabs, TabScrollControls } from '@/widgets/ide-tabs';
import './modern-shell.css';

export function ModernTopbar({
  hasActiveTab,
  inspectorOpen,
  onToggleInspector,
}: {
  hasActiveTab: boolean;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
}) {
  const workspace = useIdeTabs();
  const activeGroupId = workspace.activeGroupId ?? workspace.groups[0]?.id ?? null;
  const activeGroup = activeGroupId
    ? (workspace.groups.find((group) => group.id === activeGroupId) ?? null)
    : null;
  const [tabScroll, setTabScroll] = useState({ left: false, right: false });
  const tabScrollerRef = useRef<((direction: -1 | 1) => void) | null>(null);
  return (
    <header className="modern-topbar" data-testid="modern-topbar" data-window-drag-region="">
      <div className="modern-topbar-left">
        <OrgHeader
          topbar
          className="modern-org"
          avatarClassName={isMacDesktopShell() ? 'size-6 text-[11px]' : undefined}
        />
        <SidebarTrigger className="modern-sidebar-toggle" />
        <TabScrollControls
          canScrollLeft={Boolean(activeGroup) && tabScroll.left}
          canScrollRight={Boolean(activeGroup) && tabScroll.right}
          onScrollLeft={() => tabScrollerRef.current?.(-1)}
          onScrollRight={() => tabScrollerRef.current?.(1)}
        />
      </div>
      <div className="modern-tabbar">
        {activeGroup ? (
          <IdeGroupTabs
            key={activeGroup.id}
            groupId={activeGroup.id}
            scrollControls
            onScrollStateChange={setTabScroll}
            scrollControllerRef={tabScrollerRef}
          />
        ) : (
          <div className="flex-1" />
        )}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        data-testid="toggle-inspector"
        title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
        aria-pressed={inspectorOpen}
        disabled={!hasActiveTab}
        className={cn('modern-inspector-toggle', inspectorOpen && 'bg-muted text-foreground')}
        onClick={onToggleInspector}
      >
        <PanelRightIcon />
        <span className="sr-only">{inspectorOpen ? 'Hide inspector' : 'Show inspector'}</span>
      </Button>
    </header>
  );
}
