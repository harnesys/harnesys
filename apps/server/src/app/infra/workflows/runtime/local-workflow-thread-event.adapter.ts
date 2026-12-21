import { Injectable } from '@harnesys/brix';
import { threadEventText } from '@harnesys/studio-shared';
import type { SessionEvent } from 'harnesys';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { isHiddenThreadKind } from '../../../domain/thread/thread.ts';
import { ThreadEventsPort } from '../../../domain/thread/thread-events.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import {
  type WorkflowRunStartedThreadEventInput,
  WorkflowThreadEventPort,
} from '../../../domain/workflow/run/workflow-thread-event.port.ts';
import { enqueueThreadMessage } from '../../org-sqlite/thread-message-queue.store.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';

export const WORKFLOW_RUN_THREAD_EVENT_ORIGIN = 'workflow';

export function workflowRunThreadEventClientId(runId: string): string {
  return `workflow-run-started:${runId}`;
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

/**
 * Records the `kind: 'workflow'` thread event through the same thread transcript
 * path used by issue/trigger/approval wake events (enqueueThreadMessage with
 * `threadScoped`, no agent target). Only user chat threads receive the event:
 * subflows never reach this adapter and hidden `workflow` threads are skipped.
 */
@Injectable()
export class LocalWorkflowThreadEventAdapter extends WorkflowThreadEventPort {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly persistence: PersistenceProvider,
    private readonly threadEvents: ThreadEventsPort,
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
}
