import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { DashboardWidgetStatus, JsonValue, WidgetDoc } from '@harnesys/contracts';
import { WidgetDocSchema } from '@harnesys/contracts';
import type { Kysely, Selectable, Transaction } from 'kysely';
import type {
  DashboardInsert,
  DashboardLayoutItemInput,
  DashboardPatch,
  DashboardRecord,
  DashboardSummaryRecord,
  DashboardWidgetInsert,
  DashboardWidgetPatch,
  DashboardWidgetRecord,
} from '../../domain/dashboards/dashboard.ts';
import { DashboardStorePort } from '../../domain/dashboards/dashboard-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { DashboardWidgetsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import {
  parseJson,
  parseRect,
  toDashboardInsertRow,
  toDashboardRecord,
  toWidgetInsertRow,
} from './dashboard-store.mapper.ts';
import { readWidgetStateRows, writeWidgetStateRows } from './dashboard-widget-state.store.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class DashboardStoreAdapter extends DashboardStorePort {
  private readonly logger: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('dashboard-store');
  }

  override async list(orgId: string): Promise<DashboardSummaryRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    const rows = await reader
      .selectFrom('dashboards')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    const counts = new Map<string, number>();
    for (const row of await reader
      .selectFrom('dashboard_widgets')
      .select((eb) => ['dashboard_id', eb.fn.countAll().as('total')])
      .where('org_id', '=', orgId)
      .groupBy('dashboard_id')
      .execute()) {
      counts.set(row.dashboard_id, Number(row.total));
    }
    return rows.map((row) => ({
      ...toDashboardRecord(row),
      widgetCount: counts.get(row.id) ?? 0,
    }));
  }

  override async findDashboard(
    orgId: string,
    dashboardId: string,
  ): Promise<DashboardRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('dashboards')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', dashboardId)
      .executeTakeFirst();
    return row === undefined ? undefined : toDashboardRecord(row);
  }

  override async insertDashboard(rec: DashboardInsert): Promise<DashboardRecord> {
    const session = await this.provider.openOrg(rec.orgId);
    const row = await this.writer(rec.orgId, session)
      .insertInto('dashboards')
      .values(toDashboardInsertRow(rec))
      .returningAll()
      .executeTakeFirstOrThrow();
    return toDashboardRecord(row);
  }

  override async updateDashboard(
    orgId: string,
    dashboardId: string,
    patch: DashboardPatch,
  ): Promise<DashboardRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writer(orgId, session)
      .updateTable('dashboards')
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
        updated_at: patch.updatedAt,
      })
      .where('org_id', '=', orgId)
      .where('id', '=', dashboardId)
      .returningAll()
      .executeTakeFirst();
    return row === undefined ? undefined : toDashboardRecord(row);
  }

  override async deleteDashboard(orgId: string, dashboardId: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    return this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const widgetIds = (
        await executor
          .selectFrom('dashboard_widgets')
          .select('id')
          .where('org_id', '=', orgId)
          .where('dashboard_id', '=', dashboardId)
          .execute()
      ).map((row) => row.id);
      if (widgetIds.length > 0) {
        await executor
          .deleteFrom('dashboard_widget_state')
          .where('org_id', '=', orgId)
          .where('widget_id', 'in', widgetIds)
          .execute();
      }
      const removed = await executor
        .deleteFrom('dashboards')
        .where('org_id', '=', orgId)
        .where('id', '=', dashboardId)
        .returning('id')
        .execute();
      await executor
        .deleteFrom('dashboard_widgets')
        .where('org_id', '=', orgId)
        .where('dashboard_id', '=', dashboardId)
        .execute();
      return removed.length > 0;
    });
  }

  override async listWidgets(orgId: string, dashboardId: string): Promise<DashboardWidgetRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('dashboard_widgets')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('dashboard_id', '=', dashboardId)
      .execute();
    return rows.map((row) => this.toWidgetRecord(row));
  }

  override async findWidget(
    orgId: string,
    dashboardId: string,
    widgetId: string,
  ): Promise<DashboardWidgetRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('dashboard_widgets')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('dashboard_id', '=', dashboardId)
      .where('id', '=', widgetId)
      .executeTakeFirst();
    return row === undefined ? undefined : this.toWidgetRecord(row);
  }

  override async insertWidget(rec: DashboardWidgetInsert): Promise<DashboardWidgetRecord> {
    const session = await this.provider.openOrg(rec.orgId);
    const row = await this.writer(rec.orgId, session)
      .insertInto('dashboard_widgets')
      .values(toWidgetInsertRow(rec))
      .returningAll()
      .executeTakeFirstOrThrow();
    return this.toWidgetRecord(row);
  }

  override async updateWidget(
    orgId: string,
    dashboardId: string,
    widgetId: string,
    patch: DashboardWidgetPatch,
  ): Promise<DashboardWidgetRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const values: Partial<DashboardWidgetsTable> = { updated_at: patch.updatedAt };
    if (patch.rect !== undefined) {
      values.slot_json = JSON.stringify(patch.rect);
    }
    if (patch.doc !== undefined) {
      values.doc_json = JSON.stringify(patch.doc);
    }
    if (patch.status !== undefined) {
      values.status = patch.status;
    }
    const row = await this.writer(orgId, session)
      .updateTable('dashboard_widgets')
      .set(values)
      .where('org_id', '=', orgId)
      .where('dashboard_id', '=', dashboardId)
      .where('id', '=', widgetId)
      .returningAll()
      .executeTakeFirst();
    return row === undefined ? undefined : this.toWidgetRecord(row);
  }

  override async deleteWidget(
    orgId: string,
    dashboardId: string,
    widgetId: string,
  ): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    return this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const removed = await executor
        .deleteFrom('dashboard_widgets')
        .where('org_id', '=', orgId)
        .where('dashboard_id', '=', dashboardId)
        .where('id', '=', widgetId)
        .returning('id')
        .execute();
      await executor
        .deleteFrom('dashboard_widget_state')
        .where('org_id', '=', orgId)
        .where('widget_id', '=', widgetId)
        .execute();
      return removed.length > 0;
    });
  }

  override async updateLayout(
    orgId: string,
    dashboardId: string,
    items: DashboardLayoutItemInput[],
    updatedAt: string,
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      for (const item of items) {
        await executor
          .updateTable('dashboard_widgets')
          .set({ slot_json: JSON.stringify(item.rect), updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('dashboard_id', '=', dashboardId)
          .where('id', '=', item.widgetId)
          .execute();
      }
    });
  }

  override async readWidgetState(
    orgId: string,
    widgetId: string,
  ): Promise<Record<string, JsonValue>> {
    const session = await this.provider.openOrg(orgId);
    return readWidgetStateRows(this.reader(orgId, session), orgId, widgetId);
  }

  override async writeWidgetState(
    orgId: string,
    widgetId: string,
    state: Record<string, JsonValue>,
    updatedAt: string,
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      await rowLocked(
        executor
          .selectFrom('dashboard_widgets')
          .select('id')
          .where('org_id', '=', orgId)
          .where('id', '=', widgetId),
        session.dialect,
      ).executeTakeFirst();
      await writeWidgetStateRows(executor, orgId, widgetId, state, updatedAt);
    });
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writer(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  private toWidgetRecord(row: Selectable<DashboardWidgetsTable>): DashboardWidgetRecord {
    return {
      orgId: row.org_id,
      id: row.id,
      dashboardId: row.dashboard_id,
      rect: parseRect(row.slot_json),
      doc: this.parseDoc(row.doc_json, row.id),
      status: row.status as DashboardWidgetStatus,
      ...(row.created_by ? { createdBy: row.created_by } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** Write paths validate docs (validateWidgetDoc); a failure here means manual DB edits. */
  private parseDoc(raw: string, widgetId: string): WidgetDoc {
    const parsed = WidgetDocSchema.safeParse(parseJson(raw));
    if (parsed.success) {
      return parsed.data;
    }
    this.logger.warn({ widgetId }, 'widget doc failed schema validation; rendering fallback');
    return {
      schemaVersion: 1,
      title: 'invalid',
      primitive: 'custom',
      items: [],
      state: {},
      sources: [],
      derived: {},
      config: {},
    };
  }
}
