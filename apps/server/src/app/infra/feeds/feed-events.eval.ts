import { type EvalTerminalStreamEvent, isTerminalEvalStreamEvent } from '@harnesys/contracts';
import type { PublishFeedEntryUseCase } from '../../application/feeds/publish-feed-entry.use-case.ts';
import type {
  EvalBench,
  EvalBenchAggregate,
  EvalParticipant,
} from '../../domain/eval/eval-bench.ts';
import type { EvalBenchChange, EvalEventFrame } from '../../domain/eval/eval-events.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { clip, type FieldEntry } from './feed-events.helpers.ts';

interface EvalFrameSubject {
  benchTitle: string;
  bench: EvalBench | undefined;
  participantLabel: string;
  participant: EvalParticipant | undefined;
}

export class EvalFeedEventsPublisher {
  constructor(
    private readonly publisher: PublishFeedEntryUseCase,
    private readonly repository?: EvalRepositoryPort,
  ) {}

  async handleFrame(orgId: string, benchId: string, frame: EvalEventFrame): Promise<void> {
    const terminalEvent = frame.event;
    if (!isTerminalEvalStreamEvent(terminalEvent)) {
      return;
    }
    const aggregate = await this.findAggregate(orgId, benchId);
    const subject = frameSubject(aggregate, benchId, frame);
    const outcome = evalOutcome(terminalEvent);
    const fields: FieldEntry[] = [
      { label: 'Bench', value: clip(subject.benchTitle) },
      { label: 'Participant', value: clip(subject.participantLabel) },
      { label: 'Outcome', value: clip(outcome) },
    ];
    if (frame.caseId !== undefined) {
      fields.push({ label: 'Case', value: clip(frame.caseId) });
    }
    if (frame.repeatIndex !== undefined) {
      fields.push({ label: 'Repeat', value: String(frame.repeatIndex) });
    }
    fields.push({ label: 'Steps', value: String(frame.runStats.steps) });
    fields.push({ label: 'Tool calls', value: String(frame.runStats.toolCalls) });
    if (frame.runStats.toolErrors > 0) {
      fields.push({ label: 'Tool errors', value: String(frame.runStats.toolErrors) });
    }
    if (frame.runStats.costUsd !== null && frame.runStats.costUsd > 0) {
      fields.push({ label: 'Cost', value: `$${frame.runStats.costUsd.toFixed(4)}` });
    }
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'Eval lab',
      eventType: 'eval.run_settled',
      title: `Eval run ${outcome}: ${clip(subject.benchTitle, 100)}`,
      body: evalRunBody(terminalEvent),
      blocks: [{ type: 'fields', fields }],
      severity: evalOutcomeSeverity(outcome),
      tags: [outcome, frame.event.type],
      facets: {
        agentId: evalAgentId(subject),
        actorId: null,
      },
      refs: {
        threadId: subject.bench?.origin.threadId ?? null,
      },
      occurredAt: frame.at,
      dedupeKey: `eval-run-settled:${frame.benchId}:${frame.runId}`,
    });
  }

  async handleChange(orgId: string, benchId: string, change: EvalBenchChange): Promise<void> {
    if (change.kind === 'bench.deleted') {
      await this.publishBenchDeleted(orgId, benchId, change);
      return;
    }
    if (change.kind === 'verdict.updated') {
      await this.publishVerdictUpdated(orgId, benchId, change);
    }
  }

  private async publishBenchDeleted(
    orgId: string,
    benchId: string,
    change: EvalBenchChange,
  ): Promise<void> {
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'Eval lab',
      eventType: 'eval.bench_deleted',
      title: 'Eval bench deleted',
      body: `Eval bench ${benchId} was deleted.`,
      blocks: [
        {
          type: 'fields',
          fields: [{ label: 'Bench', value: clip(benchId) }],
        },
      ],
      severity: 'warning',
      tags: ['deleted'],
      refs: {},
      occurredAt: change.at,
      dedupeKey: `eval-bench-deleted:${benchId}`,
    });
  }

  private async publishVerdictUpdated(
    orgId: string,
    benchId: string,
    change: EvalBenchChange,
  ): Promise<void> {
    const aggregate = await this.findAggregate(orgId, benchId);
    const bench = aggregate?.bench;
    const verdict = bench?.verdict;
    if (aggregate === undefined || bench === undefined || verdict === undefined) {
      await this.publisher.execute({
        orgId,
        actorId: null,
        actorKind: 'system',
        actorLabel: 'Eval lab',
        eventType: 'eval.verdict_updated',
        title: 'Eval verdict updated',
        body: `Verdict updated for eval bench ${benchId}.`,
        blocks: [
          {
            type: 'fields',
            fields: [{ label: 'Bench', value: clip(benchId) }],
          },
        ],
        severity: 'info',
        tags: ['verdict'],
        refs: {},
        occurredAt: change.at,
        dedupeKey: `eval-verdict:${benchId}:${change.at}`,
      });
      return;
    }
    const winner = aggregate.participants.find(
      (participant) => participant.id === verdict.winnerParticipantId,
    );
    const fields: FieldEntry[] = [
      { label: 'Bench', value: clip(bench.title) },
      { label: 'Outcome', value: clip(verdict.outcome) },
    ];
    if (winner !== undefined) {
      fields.push({ label: 'Winner', value: clip(winner.label) });
    }
    const agentId =
      winner?.target.kind === 'agent' ? winner.target.agentId : (bench.origin.agentId ?? null);
    await this.publisher.execute({
      orgId,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'Eval lab',
      eventType: 'eval.verdict_updated',
      title: `Eval verdict ${verdict.outcome}: ${clip(bench.title, 100)}`,
      body: verdict.notes,
      blocks: [{ type: 'fields', fields }],
      severity: verdict.outcome === 'winner' ? 'success' : 'info',
      tags: ['verdict', verdict.outcome],
      facets: {
        agentId,
        actorId: null,
      },
      refs: {
        threadId: bench.origin.threadId ?? null,
      },
      occurredAt: verdict.updatedAt ?? change.at,
      dedupeKey: `eval-verdict:${benchId}:${verdict.updatedAt ?? change.at}:${verdict.outcome}`,
    });
  }

  private async findAggregate(
    orgId: string,
    benchId: string,
  ): Promise<EvalBenchAggregate | undefined> {
    if (this.repository === undefined) {
      return undefined;
    }
    try {
      return (await this.repository.getBenchAggregate(orgId, benchId)) ?? undefined;
    } catch {
      return undefined;
    }
  }
}

function frameSubject(
  aggregate: EvalBenchAggregate | undefined,
  benchId: string,
  frame: EvalEventFrame,
): EvalFrameSubject {
  const participant = aggregate?.participants.find((item) => item.id === frame.participantId);
  return {
    benchTitle: aggregate?.bench.title ?? benchId,
    bench: aggregate?.bench,
    participantLabel: participant?.label ?? frame.participantId,
    participant,
  };
}

function evalAgentId(subject: EvalFrameSubject): string | null {
  if (subject.participant?.target.kind === 'agent') {
    return subject.participant.target.agentId;
  }
  return subject.bench?.origin.agentId ?? null;
}

function evalOutcome(event: EvalTerminalStreamEvent): string {
  switch (event.type) {
    case 'run.completed':
      return 'completed';
    case 'run.failed':
      return 'failed';
    case 'run.cancelled':
      return 'cancelled';
    case 'run.timedOut':
      return 'timed_out';
  }
}

function evalOutcomeSeverity(outcome: string): 'success' | 'warning' | 'error' {
  if (outcome === 'completed') {
    return 'success';
  }
  if (outcome === 'cancelled') {
    return 'warning';
  }
  return 'error';
}

function evalRunBody(event: EvalTerminalStreamEvent): string {
  switch (event.type) {
    case 'run.completed':
      return clip(event.finalText, 2000);
    case 'run.failed':
      return clip(`${event.code}: ${event.message}`, 2000);
    case 'run.cancelled':
    case 'run.timedOut':
      return clip(event.reason, 2000);
  }
}
