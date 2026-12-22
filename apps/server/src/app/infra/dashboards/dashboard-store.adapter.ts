import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { JsonValue } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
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
} from '../../domain/dashboards/dashboard.ts';
import { DashboardStorePort } from '../../domain/dashboards/dashboard-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { DashboardWidgetsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { setDashboardArchived } from './dashboard-store.archive.ts';
import {
  toDashboardInsertRow,
  toDashboardRecord,
  toWidgetInsertRow,
  toWidgetRecord,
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

  override async list(
    orgId: string,
    options?: DashboardListOptions,
  ): Promise<DashboardSummaryRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    let query = reader.selectFrom('dashboards').selectAll().where('org_id', '=', orgId);
    if (options?.includeArchived !== true) {
      query = query.where('archived_at', 'is', null);
    }
    const rows = await query.execute();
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
    return await this.transactions.runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const row = await writeExecutorFor(rec.orgId)
          .insertInto('dashboards')
          .values(toDashboardInsertRow(rec))
          .returningAll()
          .executeTakeFirstOrThrow();
        return toDashboardRecord(row);
      },
      'dashboard insert',
    );
  }

  override async updateDashboard(
    orgId: string,
    dashboardId: string,
    patch: DashboardPatch,
  ): Promise<DashboardRecord | undefined> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('dashboards')
          .set({
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.color !== undefined ? { color: patch.color } : {}),
            ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
            ...(patch.archivedAt !== undefined ? { archived_at: patch.archivedAt } : {}),
            updated_at: patch.updatedAt,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', dashboardId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : toDashboardRecord(row);
      },
      'dashboard update',
    );
  }

  override async setArchived(
    orgId: string,
    dashboardId: string,
    archived: boolean,
  ): Promise<DashboardRecord | undefined> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await setDashboardArchived(writeExecutorFor(orgId), orgId, dashboardId, archived);
      },
      'dashboard archive',
    );
  }

  override async deleteDashboard(orgId: string, dashboardId: string): Promise<boolean> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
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
      },
      'dashboard delete',
    );
  }

  override async listWidgets(orgId: string, dashboardId: string): Promise<DashboardWidgetRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('dashboard_widgets')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('dashboard_id', '=', dashboardId)
      .execute();
    return rows.map((row) => toWidgetRecord(row, this.logger));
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
    return row === undefined ? undefined : toWidgetRecord(row, this.logger);
  }

  override async insertWidget(rec: DashboardWidgetInsert): Promise<DashboardWidgetRecord> {
    return await this.transactions.runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const row = await writeExecutorFor(rec.orgId)
          .insertInto('dashboard_widgets')
          .values(toWidgetInsertRow(rec))
          .returningAll()
          .executeTakeFirstOrThrow();
        return toWidgetRecord(row, this.logger);
      },
      'widget insert',
    );
  }

  override async updateWidget(
    orgId: string,
    dashboardId: string,
    widgetId: string,
    patch: DashboardWidgetPatch,
  ): Promise<DashboardWidgetRecord | undefined> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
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
        const row = await writeExecutorFor(orgId)
          .updateTable('dashboard_widgets')
          .set(values)
          .where('org_id', '=', orgId)
          .where('dashboard_id', '=', dashboardId)
          .where('id', '=', widgetId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : toWidgetRecord(row, this.logger);
      },
      'widget update',
    );
  }

  override async deleteWidget(
    orgId: string,
    dashboardId: string,
    widgetId: string,
  ): Promise<boolean> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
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
      },
      'widget delete',
    );
  }

  override async updateLayout(
    orgId: string,
    dashboardId: string,
    items: DashboardLayoutItemInput[],
    updatedAt: string,
  ): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        for (const item of items) {
          await executor
            .updateTable('dashboard_widgets')
            .set({ slot_json: JSON.stringify(item.rect), updated_at: updatedAt })
            .where('org_id', '=', orgId)
            .where('dashboard_id', '=', dashboardId)
            .where('id', '=', item.widgetId)
            .execute();
        }
      },
      'dashboard layout',
    );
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
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await rowLocked(
          executor
            .selectFrom('dashboard_widgets')
            .select('id')
            .where('org_id', '=', orgId)
            .where('id', '=', widgetId),
          session,
        ).executeTakeFirst();
        await writeWidgetStateRows(executor, orgId, widgetId, state, updatedAt);
      },
      'widget state write',
    );
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
