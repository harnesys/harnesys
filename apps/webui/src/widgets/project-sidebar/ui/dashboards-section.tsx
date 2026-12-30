import { useQuery } from '@tanstack/react-query';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  LayoutDashboardIcon,
  PlusIcon,
  RefreshCwIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  dashboardsListQuery,
  useDashboardsMutationInvalidator,
} from '@/features/dashboards/dashboards-queries';
import { resolveIcon } from '@/features/dashboards/model/icon-options';
import { openDashboardCreateDialog } from '@/features/dashboards/ui/dashboard-settings-dialog';
import { setDashboardArchived } from '@/shared/api/dashboards';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/ui/toast';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarMenu } from './sidebar-menu';
import { SidebarSkeleton } from './sidebar-skeleton';

export function DashboardsSection({
  activeDashboardId,
  onSelectDone,
}: {
  activeDashboardId: string | null;
  onSelectDone: () => void;
}) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const archiveView = useArchiveView('dashboards');
  const archivedView = archiveView === 'archived';
  const invalidateDashboards = useDashboardsMutationInvalidator(orgId);
  const listQuery = useQuery(
    dashboardsListQuery(orgId, archivedView ? { includeArchived: true } : {}),
  );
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

  const dashboards = (listQuery.data ?? []).filter((dashboard) =>
    matchesArchiveView(
      archiveView,
      ((dashboard as typeof dashboard & { archivedAt?: string | null }).archivedAt ?? null) !==
        null,
    ),
  );
  const visible = dashboards.filter((dashboard) => matchesSectionSearch(query, dashboard.name));
  const toggleArchive = async (dashboardId: string, archived: boolean): Promise<void> => {
    try {
      await setDashboardArchived(orgId, dashboardId, !archived);
      invalidateDashboards();
    } catch (error) {
      toast.add({
        title: archived ? 'Could not restore dashboard' : 'Could not archive dashboard',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    }
  };
  let content: ReactNode;
  if (listQuery.isError) {
    content = (
      <SidebarEmpty
        icon={LayoutDashboardIcon}
        title="Failed to load dashboards"
        actionLabel={listQuery.isFetching ? 'Retrying…' : 'Try again'}
        actionIcon={RefreshCwIcon}
        actionIconClassName={listQuery.isFetching ? 'animate-spin' : undefined}
        disabled={listQuery.isFetching}
        aria-busy={listQuery.isFetching}
        onAction={() => void listQuery.refetch()}
        testId="dashboards-error"
      />
    );
  } else if (listQuery.isPending) {
    content = <SidebarSkeleton rows={2} />;
  } else if (dashboards.length === 0) {
    content = archivedView ? (
      <SidebarEmpty
        title="No archived dashboards"
        hint="Archived dashboards are kept here."
        icon={LayoutDashboardIcon}
        testId="dashboards-archived-empty"
      />
    ) : (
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
        <div className="flex flex-col gap-0.5">
          {visible.map((dashboard) => (
            <DashboardRow
              key={dashboard.id}
              dashboardId={dashboard.id}
              name={dashboard.name}
              icon={dashboard.icon}
              color={dashboard.color}
              widgetCount={dashboard.widgetCount}
              selected={activeDashboardId === dashboard.id}
              archived={archivedView}
              onSelect={() => {
                void navigate(studioPath.dashboard(orgId, dashboard.id));
                onSelectDone();
              }}
              onToggleArchive={() => void toggleArchive(dashboard.id, archivedView)}
            />
          ))}
        </div>
        <span className="sr-only" data-dashboard-count={dashboards.length} />
      </>
    );
  }
  return (
    <SidebarCategory testId="dashboards-section">
      <SectionSearch
        section="dashboards"
        value={query}
        onValueChange={(value) => setQuery('dashboards', value)}
        label="Search dashboards"
        testId="dashboards-search"
      />
      {content}
    </SidebarCategory>
  );
}

export function DashboardsSectionActions() {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const startCreation = () =>
    void openDashboardCreateDialog().then((result) => {
      if (result?.action === 'created') {
        void navigate(studioPath.dashboard(orgId, result.dashboardId));
      }
    });
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Dashboards actions', testId: 'dashboards-section-menu' },
        search: 'dashboards',
        createAction: {
          label: 'New dashboard',
          testId: 'dashboards-header-create',
          onClick: startCreation,
        },
        sections: [
          {
            id: 'actions',
            label: 'Actions',
            items: [
              {
                kind: 'action',
                id: 'new-dashboard',
                label: 'New dashboard',
                icon: PlusIcon,
                testId: 'dashboards-create',
                onClick: startCreation,
              },
            ],
          },
        ],
      }}
    />
  );
}

function DashboardRow({
  dashboardId,
  name,
  icon,
  color,
  widgetCount,
  selected,
  archived = false,
  onSelect,
  onToggleArchive,
}: {
  dashboardId: string;
  name: string;
  icon: string;
  color: string | null;
  widgetCount: number;
  selected: boolean;
  archived?: boolean;
  onSelect: () => void;
  onToggleArchive: () => void;
}) {
  const DashboardIcon = resolveIcon(icon);
  return (
    <SidebarCardRow
      testId={`dashboard-${dashboardId}`}
      selected={selected}
      archived={archived}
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
      actionsCount={1}
      actions={
        <SidebarCardAction
          label={archived ? 'Restore dashboard' : 'Archive dashboard'}
          icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          data-testid={
            archived ? `dashboard-restore-${dashboardId}` : `dashboard-archive-${dashboardId}`
          }
          onClick={(event) => {
            event.stopPropagation();
            onToggleArchive();
          }}
        />
      }
      onClick={onSelect}
    />
  );
}
