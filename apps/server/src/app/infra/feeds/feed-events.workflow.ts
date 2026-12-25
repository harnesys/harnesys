import type { FeedBlock, FeedEntryFacets, FeedSeverity } from '@harnesys/contracts';
import { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import type {
  WorkflowHumanTaskRecord,
  WorkflowRunRecord,
} from '../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRuntimeEvent } from '../../domain/workflow/run/workflow-runtime-events.port.ts';
import { clip, type FieldEntry, formatDuration, workflowActor } from './feed-events.helpers.ts';

export class WorkflowFeedEventsPublisher {
  constructor(private readonly publisher: PublishFeedEntryUseCase) {}

  async handle(event: WorkflowRuntimeEvent): Promise<void> {
    if (event.type === 'run') {
      if (event.action === 'settled') {
        await this.publishRunSettled(event.orgId, event.run);
      }
      return;
    }
    if (event.action === 'requested') {
      await this.publishHumanRequested(event.orgId, event.run, event.task);
      return;
    }
    if (event.action === 'responded') {
      await this.publishHumanResponded(event.orgId, event.run, event.task);
    }
  }

  private async publishRunSettled(orgId: string, run: WorkflowRunRecord): Promise<void> {
    const outcome = run.outcome ?? run.status;
    const actor = workflowActor(run.initiator);
    await this.publisher.execute({
      orgId,
      actorId: actor.actorId,
      actorKind: actor.actorKind,
      actorLabel: actor.actorLabel,
      eventType: 'workflow.run_settled',
      title: `${run.definitionName ?? 'Workflow run'} · ${run.outcome ?? run.status}`,
      body: run.verdict ?? run.error?.message ?? run.stopReason ?? '',
      blocks: runBlocks(run),
      severity: outcomeSeverity(outcome),
      tags: [outcome],
      facets: workflowFacets(run),
      refs: {
        workflowId: run.definitionId,
        workflowRunId: run.id,
      },
      dedupeKey: `workflow-settled:${run.id}`,
    });
  }

  private async publishHumanRequested(
    orgId: string,
    run: WorkflowRunRecord,
    task: WorkflowHumanTaskRecord,
  ): Promise<void> {
    const actor = workflowActor(run.initiator);
    await this.publisher.execute({
      orgId,
      actorId: actor.actorId,
      actorKind: actor.actorKind,
      actorLabel: actor.actorLabel,
      eventType: 'workflow.human_requested',
      title: `Workflow needs input: ${run.definitionName ?? run.id}`,
      body: humanTaskBody(task, false),
      severity: 'warning',
      tags: [task.kind],
      facets: { workflowId: run.definitionId },
      refs: {
        workflowId: run.definitionId,
        workflowRunId: run.id,
      },
      dedupeKey: `workflow-human-requested:${task.id}`,
    });
  }

  private async publishHumanResponded(
    orgId: string,
    run: WorkflowRunRecord,
    task: WorkflowHumanTaskRecord,
  ): Promise<void> {
    const actor = workflowActor(task.respondedBy ?? null);
    await this.publisher.execute({
      orgId,
      actorId: actor.actorId,
      actorKind: actor.actorKind,
      actorLabel: actor.actorLabel,
      eventType: 'workflow.human_responded',
      title: `Workflow input answered: ${run.definitionName ?? run.id}`,
      body: humanTaskBody(task, true),
      severity: 'success',
      tags: [task.kind],
      facets: { workflowId: run.definitionId },
      refs: {
        workflowId: run.definitionId,
        workflowRunId: run.id,
      },
      dedupeKey: `workflow-human-responded:${task.id}`,
    });
  }
}

function outcomeSeverity(outcome: string): FeedSeverity {
  if (outcome === 'completed') {
    return 'success';
  }
  if (outcome === 'cancelled') {
    return 'warning';
  }
  return 'error';
}

function workflowFacets(
  run: WorkflowRunRecord,
): Partial<Pick<FeedEntryFacets, 'workflowId' | 'agentId' | 'actorId'>> {
  const initiator = run.initiator;
  if (initiator === null || initiator.kind !== 'agent') {
    return { workflowId: run.definitionId };
  }
  return {
    workflowId: run.definitionId,
    agentId: initiator.agentId ?? initiator.id,
    actorId: initiator.id,
  };
}

function runBlocks(run: WorkflowRunRecord): FeedBlock[] {
  return [{ type: 'fields', fields: runFields(run) }];
}

function runFields(run: WorkflowRunRecord): FieldEntry[] {
  const fields: FieldEntry[] = [{ label: 'Status', value: clip(run.status) }];
  if (run.outcome !== null) {
    fields.push({ label: 'Outcome', value: clip(run.outcome) });
  }
  if (run.verdict !== null && run.verdict.length > 0) {
    fields.push({ label: 'Verdict', value: clip(run.verdict) });
  }
  if (run.errorCode !== null && run.errorCode.length > 0) {
    fields.push({ label: 'Error code', value: clip(run.errorCode) });
  }
  const duration = formatDuration(run.startedAt ?? run.createdAt, run.settledAt ?? run.createdAt);
  if (duration !== null) {
    fields.push({ label: 'Duration', value: duration });
  }
  if (run.usage.tokens > 0) {
    fields.push({ label: 'Tokens', value: String(run.usage.tokens) });
  }
  if (run.usage.usd > 0) {
    fields.push({ label: 'Cost', value: `$${run.usage.usd.toFixed(4)}` });
  }
  return fields;
}

function humanTaskBody(task: WorkflowHumanTaskRecord, answered: boolean): string {
  const parts = [`Kind: ${task.kind}`];
  if (task.payload.title.length > 0) {
    parts.push(task.payload.title);
  }
  if (task.payload.prompt !== undefined && task.payload.prompt.length > 0) {
    parts.push(task.payload.prompt);
  }
  if (task.deadlineAt !== null && task.deadlineAt !== undefined) {
    parts.push(`Deadline: ${task.deadlineAt}`);
  }
  if (answered) {
    const response = task.response;
    if (response?.kind === 'approval') {
      parts.push(
        `Decision: ${response.decision}${response.note !== undefined ? ` (${response.note})` : ''}`,
      );
    } else if (response?.kind === 'question') {
      parts.push(`Answer: ${response.answer}`);
    } else if (response?.kind === 'form') {
      parts.push('Form response submitted');
    }
  }
  return parts.join('\n');
}
