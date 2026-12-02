import type { WidgetRect } from '@harnesys/contracts';
import { WidgetRectSchema } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type {
  DashboardInsert,
  DashboardRecord,
  DashboardWidgetInsert,
} from '../../domain/dashboards/dashboard.ts';
import type { DashboardsTable, DashboardWidgetsTable } from '../persistence/schema/org-db.ts';

export function toDashboardRecord(row: Selectable<DashboardsTable>): DashboardRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    name: row.name,
    color: row.color ?? null,
    icon: row.icon ?? 'layout-dashboard',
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
