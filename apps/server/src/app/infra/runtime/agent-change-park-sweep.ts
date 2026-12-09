import type { Logger } from '@harnesys/brix';
import type { RunLifecycleStore } from 'harnesys';
import { settleAgentChangeApproval } from '../../application/approvals/agent-change-park.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type {
  EnqueueLocalThreadMessageInput,
  EnqueueLocalThreadMessageResult,
  LocalExecutorPort,
  ThreadQueueDrainResult,
} from '../../domain/thread/local-executor.port.ts';
import { rowToRecord } from '../approvals/approval-row.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';

const SWEEP_LIMIT = 50;

export interface AgentChangeParkSweepDeps {
  orgId: string;
  persistence: PersistenceProvider;
  lifecycle: Pick<RunLifecycleStore, 'get'>;
  executor: Pick<LocalExecutorPort, 'lifecycle' | 'enqueueThreadMessage' | 'drainMessageQueue'>;
  logger?: Logger;
}

export interface AgentChangeParkSweep {
  sweep: () => Promise<void>;
}

export interface AgentChangeParkSweepWire {
  orgId: string;
  persistence: PersistenceProvider;
  lifecycle: RunLifecycleStore;
  enqueueMessage: (
    input: EnqueueLocalThreadMessageInput,
  ) => Promise<EnqueueLocalThreadMessageResult>;
  drainMessageQueue: (threadId: string) => Promise<ThreadQueueDrainResult>;
  logger?: Logger;
}

export function agentChangeParkSweepOf(input: AgentChangeParkSweepWire): AgentChangeParkSweep {
  return createAgentChangeParkSweep({
    orgId: input.orgId,
    persistence: input.persistence,
    lifecycle: input.lifecycle,
    executor: {
      lifecycle: () => Promise.resolve(input.lifecycle),
      enqueueThreadMessage: (_orgId, message) => input.enqueueMessage(message),
      drainMessageQueue: (_orgId, threadId) => input.drainMessageQueue(threadId),
    },
    ...(input.logger === undefined ? {} : { logger: input.logger }),
  });
}

export function createAgentChangeParkSweep(deps: AgentChangeParkSweepDeps): AgentChangeParkSweep {
  let inFlight = false;
  return {
    sweep: async () => {
      if (inFlight) {
        return;
      }
      inFlight = true;
      try {
        await settleDecidedParks(deps);
      } catch (error) {
        deps.logger?.warn({ err: error, orgId: deps.orgId }, 'agent change park sweep failed');
      } finally {
        inFlight = false;
      }
    },
  };
}

async function settleDecidedParks(deps: AgentChangeParkSweepDeps): Promise<void> {
  for (const run of await parkedRuns(deps)) {
    const approval = await decidedApprovalOf(deps, run.runId, run.interruptId);
    if (approval === null) {
      continue;
    }
    await settleAgentChangeApproval({
      orgId: deps.orgId,
      approval,
      executor: deps.executor,
      logger: deps.logger,
      waitMs: 0,
    });
  }
}

interface ParkedRun {
  runId: string;
  interruptId: string;
}

async function parkedRuns(deps: AgentChangeParkSweepDeps): Promise<ParkedRun[]> {
  const session = await deps.persistence.openOrg(deps.orgId);
  const rows = await kyselyExecutorFor(deps.orgId, session)
    .selectFrom('runs')
    .select(['run_id', 'interrupt_id'])
    .where('org_id', '=', deps.orgId)
    .where('status', '=', 'needs_input')
    .where('interrupt_id', 'is not', null)
    .limit(SWEEP_LIMIT)
    .execute();
  return rows.flatMap((row) =>
    row.interrupt_id === null ? [] : [{ runId: row.run_id, interruptId: row.interrupt_id }],
  );
}

async function decidedApprovalOf(
  deps: AgentChangeParkSweepDeps,
  runId: string,
  interruptId: string,
): Promise<ApprovalRecord | null> {
  const session = await deps.persistence.openOrg(deps.orgId);
  const row = await kyselyExecutorFor(deps.orgId, session)
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', deps.orgId)
    .where('run_id', '=', runId)
    .where('interrupt_id', '=', interruptId)
    .where('kind', '=', 'agent_change')
    .where('status', '<>', 'pending')
    .executeTakeFirst();
  return row === undefined ? null : rowToRecord(row);
}
