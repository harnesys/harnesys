import { sql, type Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { BuiltRunEvent } from './run-events-append.ts';

export async function insertRunEventRows(
  trx: Transaction<OrgDB>,
  built: readonly BuiltRunEvent[],
): Promise<void> {
  if (built.length === 0) {
    return;
  }
  const rows = built.map((item) => item.row);
  await sql`
    INSERT INTO run_events (
      org_id,
      thread_id,
      thread_seq,
      run_id,
      seq,
      type,
      timestamp,
      metadata,
      client_event_id,
      conversational
    )
    SELECT *
    FROM unnest(
      ${rows.map((row) => row.org_id)}::text[],
      ${rows.map((row) => row.thread_id)}::text[],
      ${rows.map((row) => row.thread_seq)}::int[],
      ${rows.map((row) => row.run_id)}::text[],
      ${rows.map((row) => row.seq)}::int[],
      ${rows.map((row) => row.type)}::text[],
      ${rows.map((row) => row.timestamp)}::bigint[],
      ${rows.map((row) => row.metadata)}::text[],
      ${rows.map((row) => row.client_event_id)}::text[],
      ${rows.map((row) => row.conversational)}::int[]
    )
  `.execute(trx);
}
