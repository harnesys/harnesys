import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { IssueChangeKind, IssueDispatchState } from '@harnesys/contracts';
import type { DeskEvent } from '@harnesys/studio-shared';
import { IssueDispatchReader } from '../../application/issues/issue-dispatch-reader.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

type SettledOrIssue = Extract<
  IssueDomainEvent,
  { type: 'issue' } | { type: 'issue-execution-settled' }
>;

@Injectable()
export class IssueWatchPublisher {
  private readonly chains = new Map<string, Promise<void>>();
  private readonly logger: Logger;

  constructor(
    private readonly hub: EventsWatchHubPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly dispatch: IssueDispatchReader,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('issue-watch');
  }

  publish(orgId: string, event: IssueDomainEvent): void {
    if (event.type !== 'issue' && event.type !== 'issue-execution-settled') {
      const deskEvent = toDeskIssueEvent(event);
      if (deskEvent !== null) {
        this.publishDesk(orgId, deskEvent);
      }
      return;
    }
    const previous = this.chains.get(orgId) ?? Promise.resolve();
    const next = previous.then(() => this.publishFrame(orgId, event));
    const tail = next.catch((error: unknown) => {
      this.logger.warn(
        { orgId, type: event.type, error },
        'issue frame publish failed; the issue state is unchanged',
      );
    });
    this.chains.set(orgId, tail);
    void tail.then(() => {
      if (this.chains.get(orgId) === tail) {
        this.chains.delete(orgId);
      }
    });
  }

  private async publishFrame(orgId: string, event: SettledOrIssue): Promise<void> {
    const issue =
      event.type === 'issue' ? event.issue : await this.issues.findById(orgId, event.issueId);
    if (!issue) {
      return;
    }
    const dispatchless =
      event.type === 'issue' && (event.change === 'comment' || event.change === 'attachment');
    let dispatch: IssueDispatchState | undefined;
    if (!dispatchless) {
      const board = await this.boards.findById(orgId, issue.boardId);
      dispatch = board ? await this.dispatch.stateFor(orgId, issue, board) : undefined;
    }
    const deskEvent =
      event.type === 'issue'
        ? toDeskIssue(issue, dispatch, event.change)
        : toDeskIssue(issue, dispatch, 'updated');
    this.publishDesk(orgId, deskEvent);
  }

  private publishDesk(orgId: string, event: DeskEvent): void {
    this.hub.publish(orgId, 'desk', { orgId, event });
  }
}

function toDeskIssue(
  issue: IssueRecord,
  dispatch: IssueDispatchState | undefined,
  change?: IssueChangeKind,
): DeskEvent {
  const { orgId: _orgId, ...rest } = issue;
  return {
    type: 'issue',
    issue: {
      ...rest,
      assigneeKind: issue.assignee?.kind ?? 'none',
      ...(dispatch === undefined ? {} : { dispatch }),
    },
    ...(change === undefined ? {} : { change }),
  };
}

function toDeskIssueEvent(event: IssueDomainEvent): DeskEvent | null {
  switch (event.type) {
    case 'issue':
    case 'issue-execution-settled':
      return null;
    case 'issue-deleted':
      return { type: 'issue-deleted', issueId: event.issueId, boardId: event.boardId };
    case 'board': {
      const { orgId: _orgBoard, ...board } = event.board;
      return {
        type: 'issue-board',
        board: { ...board, departmentId: event.board.departmentId ?? null },
      };
    }
    case 'rule-notification':
      return {
        type: 'issue-rule-notification',
        boardId: event.boardId,
        issueId: event.issueId,
        text: event.text,
      };
    case 'board-deleted':
      return { type: 'issue-board-deleted', boardId: event.boardId };
    case 'label': {
      const { orgId: _orgLabel, ...label } = event.label;
      return { type: 'issue-label', label };
    }
    case 'label-deleted':
      return { type: 'issue-label-deleted', labelId: event.labelId };
  }
}
