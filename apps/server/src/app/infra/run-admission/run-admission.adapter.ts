import { Injectable } from '@harnesys/brix';
import { RUN_TERMINAL_STATUSES } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import {
  RunAdmissionPort,
  type RunAdmissionRequest,
  type RunAdmissionUsage,
} from '../../domain/fleet/run-admission.port.ts';
import {
  evaluateRunCapacity,
  type RunCapacityDecision,
  type RunCapacityUsage,
} from '../../domain/fleet/run-capacity.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { advisoryLock } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  countAdmissionScopes,
  type RunAdmissionCounts,
  readAdmissionUsage,
} from './run-admission.counts.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

const ADVISORY_LOCK_NAMESPACE = 'run_admission';
const RECONCILE_GRACE_MS = 60_000;

@Injectable()
export class RunAdmissionAdapter extends RunAdmissionPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async admit(input: RunAdmissionRequest): Promise<RunCapacityDecision> {
    return this.transactions.runInTransaction(
      input.orgId,
      async () => {
        const session = await this.provider.openOrg(input.orgId);
        const executor = writeExecutorFor(input.orgId);
        if (await this.isAdmitted(executor, input)) {
          return { kind: 'allowed' };
        }
        for (const key of lockKeys(input)) {
          await advisoryLock(executor, session, ADVISORY_LOCK_NAMESPACE, key);
        }
        await pruneStaleLeases(executor, input.orgId, staleCutoff());
        const counts = await countAdmissionScopes(executor, session, input);
        const decision = evaluateRunCapacity({
          limits: [...input.scopes],
          usage: usageOf(counts),
        });
        if (decision.kind === 'queued') {
          return decision;
        }
        await executor
          .insertInto('run_admission_leases')
          .values({
            run_id: input.runId,
            org_id: input.orgId,
            agent_id: input.agentId,
            board_id: input.boardId,
            status_key: input.statusKey,
            admitted_at: new Date().toISOString(),
          })
          .onConflict((conflict) => conflict.column('run_id').doNothing())
          .execute();
        return { kind: 'allowed' };
      },
      'run admission',
    );
  }

  async release(orgId: string, runId: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('run_admission_leases')
          .where('org_id', '=', orgId)
          .where('run_id', '=', runId)
          .execute();
      },
      'run admission release',
    );
  }

  async usage(orgId: string): Promise<RunAdmissionUsage> {
    const session = await this.provider.openOrg(orgId);
    return readAdmissionUsage(readExecutorFor(orgId, session), session, orgId);
  }

  async reconcile(orgId: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await pruneStaleLeases(writeExecutorFor(orgId), orgId, staleCutoff());
      },
      'run admission reconcile',
    );
  }

  private async isAdmitted(executor: OrgExecutor, input: RunAdmissionRequest): Promise<boolean> {
    const row = await executor
      .selectFrom('run_admission_leases')
      .select('run_id')
      .where('org_id', '=', input.orgId)
      .where('run_id', '=', input.runId)
      .executeTakeFirst();
    return row !== undefined;
  }
}

function staleCutoff(): string {
  return new Date(Date.now() - RECONCILE_GRACE_MS).toISOString();
}

async function pruneStaleLeases(
  executor: OrgExecutor,
  orgId: string,
  cutoff: string,
): Promise<void> {
  await executor
    .deleteFrom('run_admission_leases')
    .where('org_id', '=', orgId)
    .where('admitted_at', '<', cutoff)
    .where('run_id', 'not in', (builder) =>
      builder
        .selectFrom('runs')
        .select('run_id')
        .where('org_id', '=', orgId)
        .where('status', 'not in', [...RUN_TERMINAL_STATUSES]),
    )
    .execute();
}

function usageOf(counts: RunAdmissionCounts): RunCapacityUsage {
  return {
    organization: { busy: counts.organization, queued: counts.queued },
    board: { busy: counts.board, queued: counts.queued },
    column: { busy: counts.column, queued: counts.queued },
    agent: { busy: counts.agent, queued: counts.queued },
  };
}

function lockKeys(input: RunAdmissionRequest): string[] {
  const keys = [`organization:${input.orgId}`, `agent:${input.agentId}`];
  if (input.boardId !== null) {
    keys.push(`board:${input.boardId}`);
    if (input.statusKey !== null) {
      keys.push(`column:${input.boardId}:${input.statusKey}`);
    }
  }
  return keys.sort((left, right) => left.localeCompare(right));
}
