import { Injectable } from '@harnesys/brix';
import { threadEventText } from '@harnesys/studio-shared';
import type { SessionEvent } from 'harnesys';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { isHiddenThreadKind } from '../../../domain/thread/thread.ts';
import { ThreadEventsPort } from '../../../domain/thread/thread-events.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import {
  type WorkflowRunSettledThreadEventInput,
  type WorkflowRunStartedThreadEventInput,
  WorkflowThreadEventPort,
} from '../../../domain/workflow/run/workflow-thread-event.port.ts';
import { enqueueThreadMessage } from '../../org-sqlite/thread-message-queue.store.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';

export const WORKFLOW_RUN_THREAD_EVENT_ORIGIN = 'workflow';

export function workflowRunThreadEventClientId(runId: string): string {
  return `workflow-run-started:${runId}`;
}

export function workflowRunSettledThreadEventClientId(runId: string): string {
  return `workflow-run-settled:${runId}`;
}

export function workflowRunThreadEventText(input: WorkflowRunStartedThreadEventInput): string {
  return threadEventText({
    kind: 'workflow',
    source: input.workflowId,
    code: input.runId,
    badge: input.workflowName,
    status: input.status,
    at: input.at,
    title: input.workflowName,
    fields: [
      { label: 'Workflow', value: input.workflowName },
      { label: 'Run', value: input.runId },
    ],
    body: '',
  });
}

export function workflowRunSettledThreadEventText(
  input: WorkflowRunSettledThreadEventInput,
): string {
  const fields = [
    { label: 'Workflow', value: input.workflowName },
    { label: 'Run', value: input.runId },
    { label: 'Status', value: input.status },
    ...(input.outcome === undefined || input.outcome === null
      ? []
      : [{ label: 'Outcome', value: input.outcome }]),
    ...(input.verdict === undefined || input.verdict === null
      ? []
      : [{ label: 'Verdict', value: input.verdict }]),
    ...(input.stopReason === undefined || input.stopReason === null
      ? []
      : [{ label: 'Stop reason', value: input.stopReason }]),
    ...(input.errorCode === undefined || input.errorCode === null
      ? []
      : [{ label: 'Error', value: input.errorCode }]),
  ];
  return threadEventText({
    kind: 'workflow',
    source: input.workflowId,
    code: input.runId,
    badge: input.workflowName,
    status: input.status,
    at: input.at,
    title: input.workflowName,
    fields,
    body: input.errorMessage ?? '',
    instructions: `Workflow run ${input.runId} settled with status ${input.status}. Call workflow_run_admin with action "status" and runId ${input.runId} for outputs/usage, or action "events" if you need the journal, then report the result. Do not poll workflow_run_admin action "status".`,
  });
}

/**
 * Records `kind: 'workflow'` thread events through the same thread transcript
 * path used by issue/trigger/approval wake events. Only user chat threads
 * receive events: subflows never reach this adapter and hidden `workflow`
 * threads are skipped. A settled run also queues a targeted report for the
 * calling agent so it wakes up to collect the result.
 */
@Injectable()
export class LocalWorkflowThreadEventAdapter extends WorkflowThreadEventPort {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly persistence: PersistenceProvider,
    private readonly threadEvents: ThreadEventsPort,
    private readonly executor?: LocalExecutorPort,
  ) {
    super();
  }

  override async recordRunStarted(input: WorkflowRunStartedThreadEventInput): Promise<void> {
    if (input.origin !== 'thread') {
      return;
    }
    const threadId = input.originRef?.threadId;
    if (threadId === undefined) {
      return;
    }
    const thread = await this.threads.findById(input.orgId, threadId);
    if (thread === undefined || isHiddenThreadKind(thread.kind)) {
      return;
    }
    const text = workflowRunThreadEventText(input);
    const clientEventId = workflowRunThreadEventClientId(input.runId);
    const enqueued = await enqueueThreadMessage(this.transactions, this.persistence, input.orgId, {
      threadId,
      text,
      origin: WORKFLOW_RUN_THREAD_EVENT_ORIGIN,
      clientEventId,
      targetAgentIds: [],
      threadScoped: true,
    });
    if (enqueued.duplicate || enqueued.threadSeq === null) {
      return;
    }
    const event = {
      type: 'user',
      threadSeq: enqueued.threadSeq,
      text,
      origin: WORKFLOW_RUN_THREAD_EVENT_ORIGIN,
      clientEventId,
    } as SessionEvent;
    this.threadEvents.emit(input.orgId, {
      type: 'events',
      threadId,
      events: [event],
    });
  }
  override async recordRunSettled(input: WorkflowRunSettledThreadEventInput): Promise<void> {
    if (input.origin !== 'thread') {
      return;
    }
    const threadId = input.originRef?.threadId;
    if (threadId === undefined) {
      return;
    }
    const thread = await this.threads.findById(input.orgId, threadId);
    if (thread === undefined || isHiddenThreadKind(thread.kind)) {
      return;
    }
    const agentId = input.originRef?.agentId ?? thread.autoReplyAgentId ?? undefined;
    if (agentId === undefined) {
      return;
    }
    const text = workflowRunSettledThreadEventText(input);
    const clientEventId = workflowRunSettledThreadEventClientId(input.runId);
    const enqueued = await enqueueThreadMessage(this.transactions, this.persistence, input.orgId, {
      threadId,
      text,
      origin: WORKFLOW_RUN_THREAD_EVENT_ORIGIN,
      clientEventId,
      targetAgentIds: [agentId],
      threadScoped: true,
    });
    if (enqueued.duplicate || enqueued.threadSeq === null) {
      return;
    }
    const event = {
      type: 'user',
      threadSeq: enqueued.threadSeq,
      text,
      origin: WORKFLOW_RUN_THREAD_EVENT_ORIGIN,
      clientEventId,
    } as SessionEvent;
    this.threadEvents.emit(input.orgId, {
      type: 'events',
      threadId,
      events: [event],
    });
    if (this.executor !== undefined) {
      try {
        await this.executor.drainMessageQueue(input.orgId, threadId);
      } catch {
        // The queue drains again on the next sweep; the report is already durable.
      }
    }
  }
}
