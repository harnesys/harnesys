import type { JsonValue } from '@harnesys/contracts';

export const DASHBOARDS_ROOT_KEY = ['dashboards'] as const;

export function dashboardsListQueryKey(orgId: string, includeArchived = false) {
  return [
    ...DASHBOARDS_ROOT_KEY,
    'list',
    orgId,
    ...(includeArchived ? (['archived'] as const) : []),
  ] as const;
}

export function dashboardDetailQueryKey(orgId: string, dashboardId: string) {
  return [...DASHBOARDS_ROOT_KEY, 'detail', orgId, dashboardId] as const;
}

export function widgetStateQueryKey(orgId: string, dashboardId: string, widgetId: string) {
  return [...DASHBOARDS_ROOT_KEY, 'widget-state', orgId, dashboardId, widgetId] as const;
}

export interface WidgetStateSnapshot {
  state: Record<string, JsonValue>;
}
