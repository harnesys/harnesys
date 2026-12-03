import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueCommentInsert } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';

type IssueExecutionSettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

export const BUDGET_DEATH_NOTICE_PREFIX = 'Host notice: budget exhaustion.';

export function budgetDeathNoticeBody(runId: string, message: string): string {
  return (
    `${BUDGET_DEATH_NOTICE_PREFIX} Run ${runId} ended on budget exhaustion while the ` +
    `issue waited for hand-off: ${message}. The card stays in place. Raise the agent budget ` +
    '(agents_update) and re-fire with issue_nudge, or move the card manually.'
  );
}

export function isBudgetDeathNotice(body: string, runId: string): boolean {
  return body.startsWith(BUDGET_DEATH_NOTICE_PREFIX) && body.includes(runId);
}

@Injectable()
export class BudgetDeathNoticeUseCase implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly actingActors: CollaborationActorResolver,
    logger: Logger,
  ) {
    this.log = logger.child('budget-death-notice');
  }

  onModuleInit(): void {
    this.unsubscribe = this.events.subscribe((orgId, event) => {
      if (event.type !== 'issue-execution-settled' || event.budgetExhaustion === undefined) {
        return;
      }
      void this.handle(orgId, event).catch((error: unknown) => {
        this.log.warn({ error, orgId, issueId: event.issueId }, 'budget death notice failed');
      });
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private async handle(orgId: string, event: IssueExecutionSettledEvent): Promise<void> {
    const issue = await this.issues.findById(orgId, event.issueId);
    if (!issue) {
      return;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    if (category !== 'started') {
      return;
    }
    const exhaustion = event.budgetExhaustion;
    if (exhaustion === undefined) {
      return;
    }
    const already = (await this.comments.listByIssue(orgId, issue.id)).some((comment) =>
      isBudgetDeathNotice(comment.body, event.runId),
    );
    if (already) {
      return;
    }
    const record: IssueCommentInsert = {
      id: crypto.randomUUID(),
      orgId,
      issueId: issue.id,
      authorType: 'agent',
      authorAgentId: event.agentId,
      authorActorId: await this.actingActors.resolve({
        orgId,
        agentId: event.agentId,
      }),
      body: budgetDeathNoticeBody(event.runId, exhaustion.message),
      createdAt: new Date().toISOString(),
    };
    await this.comments.insert(record);
    this.events.emit(orgId, { type: 'issue', issue });
    this.log.info({ orgId, issueId: issue.id, runId: event.runId }, 'budget death noticed');
  }
}
