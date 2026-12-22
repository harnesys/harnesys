import type { DashboardDetail, DashboardSummary } from '@harnesys/contracts';
import type { QueryClient } from '@tanstack/react-query';
import type { DashboardsChangedFrame } from '@/shared/api/dashboards';
import {
  DASHBOARDS_ROOT_KEY,
  dashboardDetailQueryKey,
  dashboardsListQueryKey,
  type WidgetStateSnapshot,
  widgetStateQueryKey,
} from './dashboards-keys';

function toSummary(detail: DashboardDetail): DashboardSummary {
  const archivedAt =
    (detail as DashboardDetail & { archivedAt?: string | null }).archivedAt ?? null;
  return {
    id: detail.id,
    orgId: detail.orgId,
    name: detail.name,
    color: detail.color,
    icon: detail.icon,
    widgetCount: detail.widgets.length,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    archivedAt,
  } as DashboardSummary;
}

function applyWidgetState(
  queryClient: QueryClient,
  orgId: string,
  frame: DashboardsChangedFrame,
): void {
  if (frame.dashboardId && frame.widgetId && frame.state) {
    queryClient.setQueryData<WidgetStateSnapshot>(
      widgetStateQueryKey(orgId, frame.dashboardId, frame.widgetId),
      { state: frame.state },
    );
    return;
  }
  void queryClient.invalidateQueries({
    queryKey: [...DASHBOARDS_ROOT_KEY, 'widget-state', orgId],
  });
}

function applyDashboardCreated(
  queryClient: QueryClient,
  orgId: string,
  frame: DashboardsChangedFrame,
): void {
  const dashboard = frame.dashboard;
  if (!dashboard) {
    return;
  }
  const summary = 'widgets' in dashboard ? toSummary(dashboard) : dashboard;
  queryClient.setQueryData<DashboardSummary[]>(dashboardsListQueryKey(orgId), (items) =>
    items?.some((item) => item.id === summary.id) ? items : [...(items ?? []), summary],
  );
}

function applyDashboardUpdated(
  queryClient: QueryClient,
  orgId: string,
  frame: DashboardsChangedFrame,
): void {
  const dashboard = frame.dashboard;
  if (!dashboard) {
    return;
  }
  const detail = 'widgets' in dashboard ? dashboard : null;
  if (detail) {
    queryClient.setQueryData<DashboardDetail>(dashboardDetailQueryKey(orgId, detail.id), detail);
  }
  const archivedAt = (detail ?? dashboard) as { archivedAt?: string | null };
  queryClient.setQueryData<DashboardSummary[]>(dashboardsListQueryKey(orgId), (items) =>
    items?.map((item) =>
      item.id === dashboard.id
        ? {
            ...item,
            name: dashboard.name,
            color: dashboard.color,
            icon: dashboard.icon,
            updatedAt: dashboard.updatedAt,
            ...(detail ? { widgetCount: detail.widgets.length } : {}),
            ...(archivedAt.archivedAt !== undefined ? { archivedAt: archivedAt.archivedAt } : {}),
          }
        : item,
    ),
  );
}

function applyDashboardDeleted(
  queryClient: QueryClient,
  orgId: string,
  frame: DashboardsChangedFrame,
): void {
  if (!frame.dashboardId) {
    return;
  }
  void queryClient.removeQueries({
    queryKey: dashboardDetailQueryKey(orgId, frame.dashboardId),
  });
  queryClient.setQueryData<DashboardSummary[]>(dashboardsListQueryKey(orgId), (items) =>
    items?.filter((item) => item.id !== frame.dashboardId),
  );
}

function invalidateDashboard(
  queryClient: QueryClient,
  orgId: string,
  dashboardId: string | undefined,
): void {
  if (dashboardId) {
    void queryClient.invalidateQueries({ queryKey: dashboardDetailQueryKey(orgId, dashboardId) });
    void queryClient.invalidateQueries({ queryKey: dashboardsListQueryKey(orgId) });
    return;
  }
  void queryClient.invalidateQueries({ queryKey: [...DASHBOARDS_ROOT_KEY, orgId] });
}

export function applyDashboardsFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: DashboardsChangedFrame,
): void {
  switch (frame.reason) {
    case 'widget.state':
      applyWidgetState(queryClient, orgId, frame);
      return;
    case 'dashboard.created':
      applyDashboardCreated(queryClient, orgId, frame);
      return;
    case 'dashboard.updated':
      applyDashboardUpdated(queryClient, orgId, frame);
      return;
    case 'dashboard.deleted':
      applyDashboardDeleted(queryClient, orgId, frame);
      return;
    default:
      invalidateDashboard(queryClient, orgId, frame.dashboardId);
  }
}
