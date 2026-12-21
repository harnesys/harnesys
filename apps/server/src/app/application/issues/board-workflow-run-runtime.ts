import type { Logger } from '@harnesys/brix';
import type { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import type { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import type {
  WorkflowBoardStartPort,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import type { BoardWorkflowSettleBus } from './board-workflow-settle-bus.ts';

export interface BoardWorkflowRunRuntime {
  runs: IssueWorkflowRunRepositoryPort;
  issues: IssueRepositoryPort;
  comments: IssueCommentRepositoryPort;
  events: IssueEventsPort;
  bus: BoardWorkflowSettleBus;
  workflows: WorkflowBoardStartPort;
  definitions: WorkflowDefinitionLookupPort;
  logger: Logger;
  isShuttingDown(): boolean;
  track<T>(promise: Promise<T>): Promise<T>;
}
