import { Injectable, Logger } from '@harnesys/brix';
import type { RunEventStore, SessionEvent } from 'harnesys';
import { approvalRequestForPark, observedParks } from '../../domain/approval/park-observer.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import { WORK_CLAIM_LEASE_SEC } from '../../domain/fleet/work-claim.constants.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { ApprovalRequestService } from '../approvals/approval-request.service.ts';
import {
  type IssueRunOutcome,
  issueRunOutcomeOf,
  issueRunStopReasonOf,
} from '../issues/issue-run-outcome.ts';
import { recordIssueRunStarted } from '../issues/issue-run-start-trail.ts';
import { releaseIssueExecution } from '../issues/release-issue-execution.ts';
export interface IngestRunEventInput {
  orgId: string;
  nodeId: string;
  runId: string;
  leaseEpoch: number;
  fromSeq: number;
  events: Array<Record<string, unknown>>;
}

export interface IngestRunEventResult {
  accepted: number;
  lastSeq: number;
}

@Injectable()
export class IngestRunEventUseCase {
  private readonly log: Logger;

  constructor(
    private readonly claims: EventClaimPort,
    private readonly executor: LocalExecutorPort,
    private readonly approvalRequests: ApprovalRequestService,
    private readonly fleetEvents: FleetEventsPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly issueExecutions: IssueExecutionPort,
    private readonly issueEvents: IssueEventsPort,
    private readonly issueRepo: IssueRepositoryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly executionJournal: IssueExecutionJournalPort,
    private readonly admission: RunAdmissionPort,
    private readonly transactions: OrgTransactionPort,
    logger: Logger,
  ) {
    this.log = logger.child('ingest-run-event');
  }

  async execute(input: IngestRunEventInput): Promise<IngestRunEventResult> {
    const claim = await this.claims.findByRun(input.orgId, input.runId);
    const now = new Date().toISOString();
    if (
      !claim ||
      claim.nodeId !== input.nodeId ||
      claim.doneAt !== null ||
      claim.leaseUntil <= now ||
      claim.leaseEpoch !== input.leaseEpoch
    ) {
      return { accepted: 0, lastSeq: 0 };
    }
    const lifecycle = await this.executor.lifecycle(input.orgId);
    const events = await this.executor.events(input.orgId);
    const record = await lifecycle.get(input.runId);
    if (!record) {
      return { accepted: 0, lastSeq: 0 };
    }
    if (record.status === 'waiting') {
      await lifecycle.transition(input.runId, record.leaseEpoch, {
        from: 'waiting',
        to: 'running',
      });
      await recordIssueRunStarted(
        {
          issues: this.issueRepo,
          threads: this.threads,
          events: this.issueEvents,
          transactions: this.transactions,
        },
        { orgId: input.orgId, threadId: record.threadId, runId: input.runId },
      );
    }
    const fresh = await lifecycle.get(input.runId);
    if (!fresh) {
      return { accepted: 0, lastSeq: 0 };
    }
    const lastSeq = fresh.lastSeq;
    const floor = Math.max(lastSeq, input.fromSeq);
    const incoming = normalizeEvents(input.events, input.runId);
    if (incoming.length === 0) {
      return { accepted: 0, lastSeq };
    }
    await this.claims.renew({
      orgId: input.orgId,
      runId: input.runId,
      nodeId: input.nodeId,
      leaseEpoch: input.leaseEpoch,
      leaseUntil: new Date(Date.now() + WORK_CLAIM_LEASE_SEC * 1000).toISOString(),
    });
    const stored = await this.writeIncoming(input, fresh.threadId, events, floor, incoming);
    await this.requestApprovalsForParks(
      input.orgId,
      fresh.threadId,
      input.runId,
      fresh.agentId,
      stored,
    );
    const outcome = issueRunOutcomeOf(incoming);
    if (outcome !== null) {
      const cancellation = cancellationOf(outcome);
      const released = await this.claims.markDone(input.orgId, input.runId, input.nodeId, now);
      await releaseIssueExecution(
        {
          orgId: input.orgId,
          issueExecutions: this.issueExecutions,
          journal: this.executionJournal,
          events: this.issueEvents,
          worktrees: this.worktrees,
          runs: lifecycle,
        },
        input.runId,
        now,
        outcome,
        { fromCancellation: cancellation.fromCancellation },
      );
      await this.admission.release(input.orgId, input.runId);
      if (released) {
        this.fleetEvents.emit(input.orgId);
      }
      const after = await lifecycle.get(input.runId);
      if (after && after.status === 'running') {
        const to = terminalStatusOf(incoming);
        await lifecycle.transition(input.runId, after.leaseEpoch, {
          from: 'running',
          to,
          stopReason: cancellation.stopReason,
        });
      }
    }
    const latest = await events.latestSeq(input.runId);
    return { accepted: stored.length, lastSeq: latest };
  }

  private async writeIncoming(
    input: IngestRunEventInput,
    threadId: string,
    events: RunEventStore,
    floor: number,
    incoming: SessionEvent[],
  ): Promise<SessionEvent[]> {
    const stored: SessionEvent[] = [];
    const persisted: SessionEvent[] = [];
    let liveBatch: SessionEvent[] = [];
    const flushLive = async (): Promise<void> => {
      if (liveBatch.length === 0) {
        return;
      }
      await this.executor.publishLive(input.orgId, threadId, input.runId, liveBatch);
      liveBatch = [];
    };
    const flushPersisted = async (): Promise<void> => {
      if (persisted.length === 0) {
        return;
      }
      const written = await Promise.resolve(
        events.appendForThread(threadId, input.runId, persisted),
      );
      stored.push(...written);
      persisted.length = 0;
    };
    for (const event of incoming) {
      const seq = typeof event.seq === 'number' ? event.seq : undefined;
      if (seq === undefined) {
        await flushPersisted();
        liveBatch.push(event);
        continue;
      }
      if (seq <= floor) {
        continue;
      }
      await flushLive();
      persisted.push(event);
    }
    await flushLive();
    await flushPersisted();
    return stored;
  }

  private async requestApprovalsForParks(
    orgId: string,
    threadId: string,
    runId: string,
    runAgentId: string | undefined,
    events: SessionEvent[],
  ): Promise<void> {
    const thread = await this.threads.findById(orgId, threadId);
    if (thread?.kind === 'workflow') {
      return;
    }
    for (const park of observedParks(threadId, runId, events)) {
      try {
        if (runAgentId === undefined) {
          this.log.debug(
            { orgId, runId, askId: park.askId },
            'plugin run has no agent; inbox approval skipped',
          );
          continue;
        }
        const input = approvalRequestForPark(park, runAgentId);
        await this.approvalRequests.request(orgId, input);
      } catch (error) {
        this.log.warn({ error, orgId, runId, askId: park.askId }, 'park approval request failed');
      }
    }
  }
}

function cancellationOf(outcome: IssueRunOutcome): {
  fromCancellation: boolean;
  stopReason?: string;
} {
  if (outcome.kind !== 'cancelled') {
    return { fromCancellation: false };
  }
  const stopReason = issueRunStopReasonOf(outcome);
  return {
    fromCancellation: true,
    ...(stopReason === null ? {} : { stopReason }),
  };
}

function normalizeEvents(events: Array<Record<string, unknown>>, runId: string): SessionEvent[] {
  const out: SessionEvent[] = [];
  for (const raw of events) {
    if (typeof raw.type !== 'string') {
      continue;
    }
    const seq = typeof raw.seq === 'number' ? raw.seq : undefined;
    out.push({ ...raw, type: raw.type, runId, seq } as SessionEvent);
  }
  return out;
}

function terminalStatusOf(events: SessionEvent[]): 'completed' | 'cancelled' | 'failed' {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const type = events[i]?.type;
    if (type === 'run.completed') {
      return 'completed';
    }
    if (type === 'run.cancelled') {
      return 'cancelled';
    }
    if (type === 'run.failed') {
      return 'failed';
    }
  }
  return 'failed';
}
