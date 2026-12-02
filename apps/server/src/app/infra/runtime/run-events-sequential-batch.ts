import type { Transaction } from 'kysely';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { RunEventObserver, RunEventPreparer } from './run-events-append.ts';
import { metaOf, preflightRuns, type RunPreflightRow } from './run-events-group-preflight.ts';
import {
  initialRunState,
  type OpOutcome,
  type QueuedAppend,
  type RunEventAppendOp,
  type RunGroupState,
} from './run-events-group-write.ts';
import { writeRunOpIsolated } from './run-events-op-write.ts';

export interface SequentialWriteDeps {
  orgId: string;
  cachedSeq: (runId: string) => number | undefined;
  bumpSeq: (runId: string, seq: number) => void;
  db?: OrgSqliteDb;
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
}

export interface SequentialWriteInput {
  rows: Map<string, RunPreflightRow>;
  outcomes: Map<RunEventAppendOp, OpOutcome>;
  savepointPrefix: string;
}

export async function writeSequentialOps(
  trx: Transaction<OrgDB>,
  entries: readonly QueuedAppend[],
  deps: SequentialWriteDeps,
  input: SequentialWriteInput,
): Promise<void> {
  if (entries.length === 0) {
    return;
  }
  let rows = input.rows;
  if (rows.size === 0) {
    rows = await preflightRuns(trx, deps.orgId, [...entries], input.outcomes);
  }
  const states = new Map<string, RunGroupState>();
  for (const [index, entry] of entries.entries()) {
    if (input.outcomes.has(entry.op)) {
      continue;
    }
    const row = rows.get(entry.op.runId);
    const state =
      states.get(entry.op.runId) ??
      initialRunState(row?.lastSeq ?? 0, deps.cachedSeq(entry.op.runId));
    states.set(entry.op.runId, state);
    const outcome = await writeRunOpIsolated({
      trx,
      orgId: deps.orgId,
      op: entry.op,
      meta: metaOf(row),
      state,
      savepoint: `${input.savepointPrefix}_${index}`,
      deps: {
        ...(deps.db === undefined ? {} : { db: deps.db }),
        ...(deps.prepare === undefined ? {} : { prepare: deps.prepare }),
        ...(deps.observe === undefined ? {} : { observe: deps.observe }),
      },
    });
    if (!outcome.ok) {
      input.outcomes.set(entry.op, { ok: false, error: outcome.error });
      continue;
    }
    deps.bumpSeq(entry.op.runId, outcome.counter);
    input.outcomes.set(entry.op, { ok: true, value: outcome.value });
  }
}

export async function writeSequentialBatch(
  trx: Transaction<OrgDB>,
  batch: readonly QueuedAppend[],
  deps: SequentialWriteDeps,
): Promise<Map<RunEventAppendOp, OpOutcome>> {
  const outcomes = new Map<RunEventAppendOp, OpOutcome>();
  await writeSequentialOps(trx, batch, deps, {
    rows: new Map(),
    outcomes,
    savepointPrefix: 'run_event_op',
  });
  return outcomes;
}
