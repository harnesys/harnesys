import { Inject, Injectable } from '@harnesys/brix';
import type { WorkflowNotifyTarget } from '@harnesys/contracts';
import type {
  WorkflowHumanTaskRecord,
  WorkflowRunRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WORKFLOW_NOTIFICATION_SINK } from '../../../domain/workflow/run/workflow-runtime.tokens.ts';
import type { WorkflowNotificationSink } from './workflow-notification.sink.ts';
import {
  type UnresolvedNotifyTarget,
  WorkflowRecipientResolver,
} from './workflow-recipient-resolver.ts';

export interface WorkflowHumanNotified {
  delivered: number;
  duplicates: number;
  failed: number;
}

export interface WorkflowNotifyNodeResult {
  delivered: number;
  duplicates: number;
  failed: number;
  truncated: boolean;
  orgNotice: boolean;
  notificationIds: string[];
  unresolved?: UnresolvedNotifyTarget[];
}

export class WorkflowNotifyTargetsUnresolvedError extends Error {
  readonly details: { unresolved: UnresolvedNotifyTarget[] };

  constructor(unresolved: UnresolvedNotifyTarget[]) {
    super(
      `notify targets could not be resolved to active users: ${unresolved
        .map(describeUnresolvedTarget)
        .join('; ')}. Update the notify node targets or pick an active teammate.`,
    );
    this.name = 'WorkflowNotifyTargetsUnresolvedError';
    this.details = { unresolved };
  }
}

function describeUnresolvedTarget(target: UnresolvedNotifyTarget): string {
  if (target.kind === 'actor') {
    return `actor ${target.actorId ?? '(missing id)'} (${target.reason})`;
  }
  if (target.kind === 'org-role') {
    return `org-role ${target.role ?? '(missing role)'} (${target.reason})`;
  }
  return `${target.kind} (${target.reason})`;
}

@Injectable()
export class WorkflowNotificationService {
  constructor(
    @Inject(WORKFLOW_NOTIFICATION_SINK) private readonly sink: WorkflowNotificationSink,
    private readonly recipients: WorkflowRecipientResolver,
  ) {}

  async notifyHumanTask(input: {
    run: WorkflowRunRecord;
    task: WorkflowHumanTaskRecord;
  }): Promise<WorkflowHumanNotified> {
    const recipients = await this.recipients.resolveHumanAssignee(
      input.run.orgId,
      input.run,
      input.task.assignee,
    );
    const result = await this.sink.notify({
      orgId: input.run.orgId,
      kind: 'workflow',
      sourceKind: 'workflow_run',
      sourceId: input.run.id,
      title: input.task.payload.title,
      text: input.task.payload.prompt ?? input.task.payload.title,
      fields: [
        { label: 'Run', value: input.run.id },
        { label: 'Workflow', value: input.run.definitionId },
        { label: 'Task', value: input.task.id },
      ],
      recipientActorIds: recipients,
      dedupeKey: `workflow-human:${input.task.runId}:${input.task.id}`,
    });
    return {
      delivered: result.delivered,
      duplicates: result.duplicates,
      failed: result.failed,
    };
  }

  async notifyNode(input: {
    run: WorkflowRunRecord;
    pathKey: string;
    attempt: number;
    title: string;
    text: string;
    targets: readonly WorkflowNotifyTarget[];
  }): Promise<WorkflowNotifyNodeResult> {
    const resolved = await this.recipients.resolveNotifyTargets(
      input.run.orgId,
      input.run,
      input.targets,
    );
    const blocking = resolved.unresolved.filter((entry) => entry.blocking);
    if (blocking.length > 0) {
      throw new WorkflowNotifyTargetsUnresolvedError(blocking);
    }
    const result = await this.sink.notify({
      orgId: input.run.orgId,
      kind: 'workflow',
      sourceKind: 'workflow_run',
      sourceId: input.run.id,
      title: input.title,
      text: input.text,
      fields: [
        { label: 'Run', value: input.run.id },
        { label: 'Step', value: input.pathKey },
      ],
      recipientActorIds: resolved.actorIds,
      dedupeKey: `workflow-notify:${input.run.id}:${input.pathKey}:${input.attempt}`,
    });
    return {
      delivered: result.delivered,
      duplicates: result.duplicates,
      failed: result.failed,
      truncated: result.truncated,
      orgNotice: result.orgNotice,
      notificationIds: result.notificationIds ?? [],
      ...(resolved.unresolved.length === 0 ? {} : { unresolved: resolved.unresolved }),
    };
  }

  async notifyRunSettled(input: {
    run: WorkflowRunRecord;
    title: string;
    text: string;
  }): Promise<void> {
    const recipients = await this.recipients.resolveRunInitiatorOrLeaders(
      input.run.orgId,
      input.run,
    );
    await this.sink.notify({
      orgId: input.run.orgId,
      kind: 'workflow',
      sourceKind: 'workflow_run',
      sourceId: input.run.id,
      title: input.title,
      text: input.text,
      fields: [
        { label: 'Run', value: input.run.id },
        { label: 'Status', value: input.run.status },
      ],
      recipientActorIds: recipients,
      dedupeKey: `workflow-run-settled:${input.run.id}`,
    });
  }
}
