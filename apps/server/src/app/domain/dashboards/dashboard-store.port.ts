import type { JsonValue } from '@harnesys/contracts';
import type {
  DashboardInsert,
  DashboardLayoutItemInput,
  DashboardListOptions,
  DashboardPatch,
  DashboardRecord,
  DashboardSummaryRecord,
  DashboardWidgetInsert,
  DashboardWidgetPatch,
  DashboardWidgetRecord,
} from './dashboard.ts';

export abstract class DashboardStorePort {
  abstract list(orgId: string, options?: DashboardListOptions): Promise<DashboardSummaryRecord[]>;

  abstract findDashboard(orgId: string, dashboardId: string): Promise<DashboardRecord | undefined>;

  abstract insertDashboard(rec: DashboardInsert): Promise<DashboardRecord>;

  abstract updateDashboard(
    orgId: string,
    dashboardId: string,
    patch: DashboardPatch,
  ): Promise<DashboardRecord | undefined>;

  abstract setArchived(
    orgId: string,
    dashboardId: string,
    archived: boolean,
  ): Promise<DashboardRecord | undefined>;

  abstract deleteDashboard(orgId: string, dashboardId: string): Promise<boolean>;

  abstract listWidgets(orgId: string, dashboardId: string): Promise<DashboardWidgetRecord[]>;

  abstract findWidget(
    orgId: string,
    dashboardId: string,
    widgetId: string,
  ): Promise<DashboardWidgetRecord | undefined>;

  abstract insertWidget(rec: DashboardWidgetInsert): Promise<DashboardWidgetRecord>;

  abstract updateWidget(
    orgId: string,
    dashboardId: string,
    widgetId: string,
    patch: DashboardWidgetPatch,
  ): Promise<DashboardWidgetRecord | undefined>;

  abstract deleteWidget(orgId: string, dashboardId: string, widgetId: string): Promise<boolean>;

  abstract updateLayout(
    orgId: string,
    dashboardId: string,
    items: DashboardLayoutItemInput[],
    updatedAt: string,
  ): Promise<void>;

  abstract readWidgetState(orgId: string, widgetId: string): Promise<Record<string, JsonValue>>;

  abstract writeWidgetState(
    orgId: string,
    widgetId: string,
    state: Record<string, JsonValue>,
    updatedAt: string,
  ): Promise<void>;
}
