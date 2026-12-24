import { PanelRightIcon } from 'lucide-react';
import { useIdeTabs } from '@/features/ide';
import { isMacDesktopShell } from '@/features/pwa/model/pwa';
import { OrgHeader } from '@/features/switch-org';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { SidebarTrigger, useSidebar } from '@/shared/ui/sidebar';
import { IdeGroupTabs } from '@/widgets/ide-tabs';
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
  const { isMobile } = useSidebar();
  const activeGroupId = workspace.activeGroupId ?? workspace.groups[0]?.id ?? null;
  const activeGroup = activeGroupId
    ? (workspace.groups.find((group) => group.id === activeGroupId) ?? null)
    : null;
  return (
    <header className="modern-topbar" data-testid="modern-topbar" data-window-drag-region="">
      <div className="modern-topbar-left">
        {isMobile ? null : (
          <OrgHeader
            topbar
            className="modern-org"
            avatarClassName={isMacDesktopShell() ? 'size-6 text-[11px]' : undefined}
          />
        )}
        <SidebarTrigger className="modern-sidebar-toggle" />
      </div>
      <div className="modern-tabbar">
        {activeGroup ? (
          <IdeGroupTabs key={activeGroup.id} groupId={activeGroup.id} />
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
