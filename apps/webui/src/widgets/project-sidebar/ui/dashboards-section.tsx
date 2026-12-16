import { useQuery } from '@tanstack/react-query';
import { CogIcon, LayoutDashboardIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { dashboardsListQuery } from '@/features/dashboards/dashboards-queries';
import { resolveIcon } from '@/features/dashboards/model/icon-options';
import {
  openDashboardCreateDialog,
  openDashboardSettingsDialog,
} from '@/features/dashboards/ui/dashboard-settings-dialog';
import { useIdeStore } from '@/features/ide';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';

export function DashboardsSection({ onSelectDone }: { onSelectDone: () => void }) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const listQuery = useQuery(dashboardsListQuery(orgId));
  const query = useSectionSearchStore((state) => state.queries.dashboards);
  const setQuery = useSectionSearchStore((state) => state.setQuery);

  const startCreation = (): void => {
    if (!orgId) {
      return;
    }
    void openDashboardCreateDialog().then((result) => {
      if (result?.action === 'created') {
        void navigate(studioPath.dashboard(orgId, result.dashboardId));
        onSelectDone();
      }
    });
  };

  const openSettings = (
    dashboardId: string,
    initial: { name: string; color: string | null; icon: string },
  ): void => {
    void openDashboardSettingsDialog(dashboardId, initial).then((result) => {
      if (result?.action === 'removed') {
        useIdeStore.getState().closeByEntity(orgId, 'dashboard', dashboardId);
      }
    });
  };

  const dashboards = listQuery.data ?? [];
  const visible = dashboards.filter((dashboard) => matchesSectionSearch(query, dashboard.name));
  let content: ReactNode;
  if (listQuery.isError) {
    content = <SidebarEmpty title="Failed to load dashboards" testId="dashboards-error" />;
  } else if (listQuery.isPending) {
    content = (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  } else if (dashboards.length === 0) {
    content = (
      <SidebarEmpty
        title="No dashboards yet"
        hint="Collect charts and live metrics on a board."
        icon={LayoutDashboardIcon}
        actionLabel="New dashboard"
        onAction={startCreation}
        testId="dashboards-empty"
      />
    );
  } else {
    content = (
      <>
        {visible.length === 0 ? (
          <SectionSearchEmpty
            onClear={() => setQuery('dashboards', '')}
            testId="dashboards-search-empty"
          />
        ) : null}
        {visible.map((dashboard) => (
          <DashboardRow
            key={dashboard.id}
            dashboardId={dashboard.id}
            name={dashboard.name}
            icon={dashboard.icon}
            color={dashboard.color}
            widgetCount={dashboard.widgetCount}
            selected={false}
            onSelect={() => {
              void navigate(studioPath.dashboard(orgId, dashboard.id));
              onSelectDone();
            }}
            onSettings={() =>
              openSettings(dashboard.id, {
                name: dashboard.name,
                color: dashboard.color,
                icon: dashboard.icon,
              })
            }
          />
        ))}
        <span className="sr-only" data-dashboard-count={dashboards.length} />
      </>
    );
  }
  return (
    <div className="flex flex-col gap-0.5 pb-1">
      <SectionSearch
        section="dashboards"
        value={query}
        onValueChange={(value) => setQuery('dashboards', value)}
        label="Search dashboards"
        testId="dashboards-search"
      />
      {content}
    </div>
  );
}

export function DashboardsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  return (
    <SectionMenu
      label="Dashboards actions"
      contentClassName="w-48"
      testId="dashboards-section-menu"
    >
      <SectionSearchToggle section="dashboards" />
      <DropdownMenuItem
        data-testid="dashboards-create"
        onClick={() =>
          void openDashboardCreateDialog().then((result) => {
            if (result?.action === 'created') {
              void navigate(studioPath.dashboard(orgId, result.dashboardId));
            }
          })
        }
      >
        <PlusIcon className="size-3" />
        New dashboard
      </DropdownMenuItem>
    </SectionMenu>
  );
}

function DashboardRow({
  dashboardId,
  name,
  icon,
  color,
  widgetCount,
  selected,
  onSelect,
  onSettings,
}: {
  dashboardId: string;
  name: string;
  icon: string;
  color: string | null;
  widgetCount: number;
  selected: boolean;
  onSelect: () => void;
  onSettings: () => void;
}) {
  const DashboardIcon = resolveIcon(icon);
  return (
    <SidebarCardRow
      testId={`dashboard-${dashboardId}`}
      selected={selected}
      leading={
        <span
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
            entityColorTintClass(color),
          )}
          style={entityColorTintStyle(color)}
        >
          <DashboardIcon className="size-4" />
        </span>
      }
      title={name}
      meta={`${widgetCount} ${widgetCount === 1 ? 'widget' : 'widgets'}`}
      actions={
        <Button
          variant="ghost"
          size="icon-xs"
          title="Configure dashboard"
          data-testid={`dashboard-config-${dashboardId}`}
          onClick={(event) => {
            event.stopPropagation();
            onSettings();
          }}
        >
          <CogIcon className="text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
          <span className="sr-only">Configure dashboard</span>
        </Button>
      }
      onClick={onSelect}
    />
  );
}
