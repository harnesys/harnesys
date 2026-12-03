import { codedRunError, type PendingSessionEvent } from 'harnesys';
import type { Transaction } from 'kysely';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { clientEventIdOf } from './run-events-append.ts';
import {
  type RunEventAppendOp,
  type RunGroupMeta,
  type RunGroupState,
  type RunGroupWriteDeps,
  type StoredOp,
  writeRunOp,
} from './run-events-group-write.ts';
import { withRunEventSavepoint } from './run-events-savepoint.ts';

export type IsolatedOpOutcome =
  | { ok: true; value: StoredOp; counter: number }
  | { ok: false; error: unknown };

export interface IsolatedOpWrite {
  trx: Transaction<OrgDB>;
  orgId: string;
  op: RunEventAppendOp;
  meta: RunGroupMeta | undefined;
  state: RunGroupState;
  savepoint: string;
  deps: RunGroupWriteDeps;
}

function hasClientEventId(event: PendingSessionEvent): boolean {
  return clientEventIdOf(event) !== undefined;
}

export async function writeRunOpIsolated(input: IsolatedOpWrite): Promise<IsolatedOpOutcome> {
  const attempt = (name: string) =>
    withRunEventSavepoint(input.trx, name, () =>
      writeRunOp({
        executor: input.trx,
        orgId: input.orgId,
        op: input.op,
        meta: input.meta,
        deps: input.deps,
        state: input.state,
      }),
    );
  let outcome = await attempt(input.savepoint);
  if (!outcome.ok && isUniqueViolation(outcome.error)) {
    if (input.op.events.some(hasClientEventId)) {
      outcome = await attempt(`${input.savepoint}_replay`);
    }
    if (!outcome.ok && !input.op.advisorySeq && isUniqueViolation(outcome.error)) {
      outcome = {
        ok: false,
        error: codedRunError('run_event_seq_conflict', `run ${input.op.runId} seq conflict`),
      };
    }
  }
  if (!outcome.ok) {
    return { ok: false, error: outcome.error };
  }
  return {
    ok: true,
    value: outcome.value.stored,
    counter: outcome.value.counter,
  };
}
