import { sql, type Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export type SavepointOutcome<T> = { ok: true; value: T } | { ok: false; error: unknown };

export async function withRunEventSavepoint<T>(
  trx: Transaction<OrgDB>,
  name: string,
  work: () => Promise<T>,
): Promise<SavepointOutcome<T>> {
  await sql`SAVEPOINT ${sql.id(name)}`.execute(trx);
  let value: T;
  try {
    value = await work();
  } catch (error) {
    await sql`ROLLBACK TO SAVEPOINT ${sql.id(name)}`.execute(trx);
    await sql`RELEASE SAVEPOINT ${sql.id(name)}`.execute(trx);
    return { ok: false, error };
  }
  await sql`RELEASE SAVEPOINT ${sql.id(name)}`.execute(trx);
  return { ok: true, value };
}
