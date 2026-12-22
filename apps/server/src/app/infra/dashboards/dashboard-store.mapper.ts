import type { Logger } from '@harnesys/brix';
import type { DashboardWidgetStatus, WidgetDoc, WidgetRect } from '@harnesys/contracts';
import { WidgetDocSchema, WidgetRectSchema } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type {
  DashboardInsert,
  DashboardRecord,
  DashboardWidgetInsert,
  DashboardWidgetRecord,
} from '../../domain/dashboards/dashboard.ts';
import type { DashboardsTable, DashboardWidgetsTable } from '../persistence/schema/org-db.ts';

export function toDashboardRecord(row: Selectable<DashboardsTable>): DashboardRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    name: row.name,
    color: row.color ?? null,
    icon: row.icon ?? 'layout-dashboard',
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toDashboardInsertRow(rec: DashboardInsert): DashboardsTable {
  return {
    org_id: rec.orgId,
    id: rec.id,
    name: rec.name,
    color: rec.color ?? null,
    icon: rec.icon ?? null,
    archived_at: rec.archivedAt ?? null,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

export function toWidgetInsertRow(rec: DashboardWidgetInsert): DashboardWidgetsTable {
  return {
    org_id: rec.orgId,
    id: rec.id,
    dashboard_id: rec.dashboardId,
    slot_json: JSON.stringify(rec.rect),
    doc_json: JSON.stringify(rec.doc),
    status: rec.status,
    created_by: rec.createdBy ?? null,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

export function parseRect(raw: string): WidgetRect {
  const parsed = WidgetRectSchema.safeParse(parseJson(raw));
  return parsed.success ? parsed.data : { x: 0, y: 0, w: 384, h: 240 };
}

export function parseJson(raw: string): unknown {
  return JSON.parse(raw) as unknown;
}

const INVALID_WIDGET_DOC: WidgetDoc = {
  schemaVersion: 1,
  title: 'invalid',
  primitive: 'custom',
  items: [],
  state: {},
  sources: [],
  derived: {},
  config: {},
};

export function toWidgetRecord(
  row: Selectable<DashboardWidgetsTable>,
  logger: Logger,
): DashboardWidgetRecord {
  const parsed = WidgetDocSchema.safeParse(parseJson(row.doc_json));
  if (!parsed.success) {
    logger.warn({ widgetId: row.id }, 'widget doc failed schema validation; rendering fallback');
  }
  return {
    orgId: row.org_id,
    id: row.id,
    dashboardId: row.dashboard_id,
    rect: parseRect(row.slot_json),
    doc: parsed.success ? parsed.data : INVALID_WIDGET_DOC,
    status: row.status as DashboardWidgetStatus,
    ...(row.created_by ? { createdBy: row.created_by } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
