import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';

@Injectable()
export class IssueEventsBridge implements ModuleInitHook, ModuleDestroyHook {
  private readonly logger: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly issueEvents: IssueEventsPort,
    private readonly bus: EventBusPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('issue-events-bridge');
  }

  onModuleInit(): void {
    this.unsubscribe = this.issueEvents.subscribe((orgId, event) => this.publish(orgId, event));
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private publish(orgId: string, event: IssueDomainEvent): void {
    try {
      this.publishInner(orgId, event);
    } catch (error) {
      this.logger.warn({ err: error, orgId, type: event.type }, 'issue event bridge failed');
    }
  }

  private publishInner(orgId: string, event: IssueDomainEvent): void {
    switch (event.type) {
      case 'issue':
        this.bus.publish(orgId, 'platform:issues:changed', {
          orgId,
          issueId: event.issue.id,
          boardId: event.issue.boardId,
          change: event.change ?? 'updated',
          issue: issueSnapshot(event.issue),
          comment: event.comment ? { id: event.comment.id, text: event.comment.text } : null,
        });
        return;
      case 'issue-deleted':
        this.bus.publish(orgId, 'platform:issues:deleted', {
          orgId,
          issueId: event.issueId,
          boardId: event.boardId,
        });
        return;
      case 'issue-execution-settled':
        this.bus.publish(orgId, 'platform:issues:execution-settled', {
          orgId,
          issueId: event.issueId,
          runId: event.runId,
          agentId: event.agentId,
          outcome: event.outcome,
          verdict: event.verdict ?? null,
          message: event.message ?? null,
          code: event.code ?? null,
          report: event.report ?? null,
          startedAt: event.startedAt,
          settledAt: event.settledAt,
          budgetExhaustion: event.budgetExhaustion ?? null,
        });
        return;
      default:
        return;
    }
  }
}

function issueSnapshot(issue: IssueRecord) {
  return {
    id: issue.id,
    title: issue.title,
    statusKey: issue.statusKey,
    priority: issue.priority,
    assigneeAgentId: issue.assigneeAgentId,
    assigneeActorId: issue.assigneeActorId,
    assigneeKind: issue.assignee?.kind ?? 'none',
    labels: issue.labels,
    closedAt: issue.closedAt,
    updatedAt: issue.updatedAt,
    sourceId: issue.sourceId,
  };
}
