import { Injectable } from '@harnesys/brix';
import type { TeamBootstrapResult } from '@harnesys/contracts';
import { TeamBootstrapResultSchema } from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import {
  type TeamBootstrapRunClaim,
  TeamBootstrapRunPort,
} from '../../domain/teams/team-bootstrap-run.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { TeamBootstrapRunsTable } from '../persistence/schema/org-db.ts';

type RunRow = Selectable<TeamBootstrapRunsTable>;

const STATUS_PENDING = 'pending';
const STATUS_COMPLETED = 'completed';

@Injectable()
export class TeamBootstrapRunStore extends TeamBootstrapRunPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async claim(orgId: string, idempotencyKey: string, now: string): Promise<TeamBootstrapRunClaim> {
    const id = runIdFor(orgId, idempotencyKey);
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const inserted = await writeExecutorFor(orgId)
          .insertInto('team_bootstrap_runs')
          .values({
            id,
            org_id: orgId,
            status: STATUS_PENDING,
            detail: null,
            created_at: now,
            finished_at: null,
          })
          .onConflict((conflict) => conflict.column('id').doNothing())
          .returning('id')
          .executeTakeFirst();
        if (inserted !== undefined) {
          return { status: 'claimed' };
        }
        const row = await readExecutorFor(orgId, session)
          .selectFrom('team_bootstrap_runs')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`team bootstrap run ${id} conflicted but was not found`);
        }
        return { status: 'stored', result: storedResult(row, idempotencyKey) };
      },
      'team bootstrap run claim',
    );
  }

  async complete(
    orgId: string,
    idempotencyKey: string,
    result: TeamBootstrapResult,
    now: string,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('team_bootstrap_runs')
          .set({
            status: STATUS_COMPLETED,
            detail: JSON.stringify(result),
            finished_at: now,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', runIdFor(orgId, idempotencyKey))
          .execute();
      },
      'team bootstrap run complete',
    );
  }
}

function runIdFor(orgId: string, idempotencyKey: string): string {
  return `${orgId}:${idempotencyKey}`;
}

function storedResult(row: RunRow, idempotencyKey: string): TeamBootstrapResult {
  if (row.status !== STATUS_COMPLETED || row.detail === null) {
    throw new TeamValidationException(
      `team bootstrap run "${idempotencyKey}" is still in progress; retry after it finishes`,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(row.detail);
  } catch {
    throw new Error(`team bootstrap run "${idempotencyKey}" has unreadable stored detail`);
  }
  const parsed = TeamBootstrapResultSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`team bootstrap run "${idempotencyKey}" has invalid stored detail`);
  }
  return parsed.data;
}
