import type { Logger } from '@harnesys/brix';
import { type AgentChangeWakeOutcome, agentChangeWakeText } from '@harnesys/studio-shared';
import { type PendingSessionEvent, RUN_NON_TERMINAL, type RunLifecycleStore } from 'harnesys';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import {
  APPROVAL_WAKE_ORIGIN,
  type LocalExecutorPort,
} from '../../domain/thread/local-executor.port.ts';

const PARK_POLL_MS = 100;
const PARK_WAIT_MS = 5_000;

export type SettleAgentChangeResult = 'settled' | 'pending' | 'skipped';

export interface SettleAgentChangeInput {
  orgId: string;
  approval: ApprovalRecord;
  executor: Pick<LocalExecutorPort, 'lifecycle' | 'enqueueThreadMessage' | 'drainMessageQueue'>;
  logger?: Logger;
  waitMs?: number;
}

export async function settleAgentChangeApproval(
  input: SettleAgentChangeInput,
): Promise<SettleAgentChangeResult> {
  const { orgId, approval, executor, logger } = input;
  const threadId = approval.threadId;
  const change = approval.context.change;
  if (change === undefined) {
    return 'skipped';
  }
  const lifecycle = await executor.lifecycle(orgId);
  const run = await lifecycle.get(approval.runId);
  if (run === null || !RUN_NON_TERMINAL.includes(run.status)) {
    return 'skipped';
  }
  try {
    if (threadId !== null) {
      await executor.enqueueThreadMessage(orgId, {
        threadId,
        text: agentChangeWakeText({
          outcome: outcomeOf(approval),
          changeId: change.changeId,
          requestedBy: change.requestedBy.name,
          reason: change.reason,
          diff: change.diff,
          ...(approval.context.note === undefined ? {} : { note: approval.context.note }),
        }),
        targetAgentIds: [change.requestedBy.agentId],
        origin: APPROVAL_WAKE_ORIGIN,
        clientEventId: `agent-change-decision:${approval.id}`,
        threadScoped: true,
      });
    }
  } catch (error) {
    logger?.warn(
      { err: error, orgId, approvalId: approval.id, threadId },
      'agent change decision wake enqueue failed',
    );
    return 'pending';
  }
  const finished = await finishParkedRun({
    orgId,
    runId: approval.runId,
    executor,
    logger,
    waitMs: input.waitMs ?? PARK_WAIT_MS,
  });
  if (!finished) {
    return 'pending';
  }
  if (threadId === null) {
    return 'settled';
  }
  try {
    await executor.drainMessageQueue(orgId, threadId);
  } catch (error) {
    logger?.warn(
      { err: error, orgId, approvalId: approval.id, threadId },
      'agent change decision wake drain failed',
    );
  }
  return 'settled';
}

function outcomeOf(approval: ApprovalRecord): AgentChangeWakeOutcome {
  if (approval.status === 'approved') {
    return 'approved';
  }
  if (approval.status === 'denied') {
    return 'denied';
  }
  return 'expired';
}

interface FinishParkedRunInput {
  orgId: string;
  runId: string;
  executor: Pick<LocalExecutorPort, 'lifecycle'>;
  logger?: Logger;
  waitMs: number;
}

type CompleteOutcome = 'done' | 'retry' | 'failed';

async function finishParkedRun(input: FinishParkedRunInput): Promise<boolean> {
  const lifecycle = await input.executor.lifecycle(input.orgId);
  const deadline = Date.now() + input.waitMs;
  for (;;) {
    const rec = await lifecycle.get(input.runId);
    if (rec === null || !RUN_NON_TERMINAL.includes(rec.status)) {
      return true;
    }
    if (rec.status === 'needs_input') {
      const outcome = await completeParkedRun(lifecycle, input, rec.leaseEpoch);
      if (outcome === 'done') {
        return true;
      }
      if (outcome === 'failed') {
        return false;
      }
      continue;
    }
    if (Date.now() >= deadline) {
      input.logger?.warn(
        { orgId: input.orgId, runId: input.runId, status: rec.status },
        'agent change park did not settle in time',
      );
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, PARK_POLL_MS));
  }
}

async function completeParkedRun(
  lifecycle: RunLifecycleStore,
  input: FinishParkedRunInput,
  epoch: number,
): Promise<CompleteOutcome> {
  try {
    await lifecycle.transition(input.runId, epoch, {
      from: 'needs_input',
      to: 'completed',
      interruptId: null,
      events: [{ type: 'run.completed' } as PendingSessionEvent],
    });
    return 'done';
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === 'lease_stale' || code === 'already_resumed') {
      return 'retry';
    }
    input.logger?.warn(
      { err: error, orgId: input.orgId, runId: input.runId },
      'agent change park settle failed',
    );
    return 'failed';
  }
}
