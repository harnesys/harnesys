import type { JsonValue } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { parseJson } from './dashboard-store.mapper.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function readWidgetStateRows(
  db: OrgExecutor,
  orgId: string,
  widgetId: string,
): Promise<Record<string, JsonValue>> {
  const rows = await db
    .selectFrom('dashboard_widget_state')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('widget_id', '=', widgetId)
    .execute();
  const state: Record<string, JsonValue> = {};
  for (const row of rows) {
    state[row.key] = parseJson(row.value_json) as JsonValue;
  }
  return state;
}

export async function writeWidgetStateRows(
  db: OrgExecutor,
  orgId: string,
  widgetId: string,
  state: Record<string, JsonValue>,
  updatedAt: string,
): Promise<void> {
  const keys = Object.keys(state);
  let removal = db
    .deleteFrom('dashboard_widget_state')
    .where('org_id', '=', orgId)
    .where('widget_id', '=', widgetId);
  if (keys.length > 0) {
    removal = removal.where('key', 'not in', keys);
  }
  await removal.execute();
  for (const [key, value] of Object.entries(state)) {
    await db
      .insertInto('dashboard_widget_state')
      .values({
        org_id: orgId,
        widget_id: widgetId,
        key,
        value_json: JSON.stringify(value),
        updated_at: updatedAt,
      })
      .onConflict((oc) =>
        oc.columns(['org_id', 'widget_id', 'key']).doUpdateSet({
          value_json: JSON.stringify(value),
          updated_at: updatedAt,
        }),
      )
      .execute();
  }
}
