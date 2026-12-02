import { type SQL, sql } from 'drizzle-orm';
import type { ExpressionBuilder, ExpressionWrapper, SqlBool } from 'kysely';
import { eventClaimsTable, runsTable } from '../org-sqlite/schema/index.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export function notWorkerClaimedRun(): SQL {
  return sql`NOT EXISTS (
    SELECT 1 FROM ${eventClaimsTable}
    WHERE ${eventClaimsTable.runId} = ${runsTable.runId}
      AND ${eventClaimsTable.orgId} = ${runsTable.orgId}
      AND ${eventClaimsTable.doneAt} IS NULL
  )`;
}

export function notWorkerClaimedRunKysely(
  eb: ExpressionBuilder<OrgDB, 'runs'>,
): ExpressionWrapper<OrgDB, 'runs', SqlBool> {
  return eb.not(
    eb.exists(
      eb
        .selectFrom('event_claims')
        .select('event_claims.run_id')
        .whereRef('event_claims.run_id', '=', 'runs.run_id')
        .whereRef('event_claims.org_id', '=', 'runs.org_id')
        .where('event_claims.done_at', 'is', null),
    ),
  );
}
