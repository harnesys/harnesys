import { HttpException } from '@harnesys/brix';
import type { WorkerOrgOperation } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { GetIssueUseCase } from '../issues/get-issue.use-case.ts';
import type { ListIssueBoardsUseCase } from '../issues/list-issue-boards.use-case.ts';
import type { ListIssueLabelsUseCase } from '../issues/list-issue-labels.use-case.ts';
import type { ListIssuesUseCase } from '../issues/list-issues.use-case.ts';
import type { PreviewBoardRulesUseCase } from '../issues/preview-board-rules.use-case.ts';
import type { ListSourcesUseCase } from '../source/list-sources.use-case.ts';
import type { WorkerOperationRunContext } from './execute-worker-org-operation.use-case.ts';

export interface WorkerIssueReadOperations {
  listBoards: Pick<ListIssueBoardsUseCase, 'execute'>;
  listSources: Pick<ListSourcesUseCase, 'execute'>;
  listIssues: Pick<ListIssuesUseCase, 'execute'>;
  getIssue: Pick<GetIssueUseCase, 'execute'>;
  previewBoardRules: Pick<PreviewBoardRulesUseCase, 'execute'>;
  listLabels: Pick<ListIssueLabelsUseCase, 'execute'>;
}

export async function dispatchWorkerIssueReadOperation(
  orgId: string,
  context: WorkerOperationRunContext,
  operation: WorkerOrgOperation,
  actors: ActorDirectoryPort,
  issues: WorkerIssueReadOperations,
): Promise<unknown> {
  switch (operation.kind) {
    case 'issue.listBoards':
      return issues.listBoards.execute(orgId);
    case 'issue.listSources':
      return issues.listSources.execute({ orgId, surfaceHostId: null });
    case 'issue.list':
      return listIssuesRead(orgId, operation, actors, issues);
    case 'issue.get':
      return issues.getIssue.execute({
        orgId,
        issueId: operation.issueId,
        ...(operation.statusKey !== undefined ? { statusKey: operation.statusKey } : {}),
      });
    case 'issue.previewBoardRule':
    case 'issue.previewMove':
      return previewIssueRead(orgId, context, operation, issues);
    case 'issue.listLabels':
      return issues.listLabels.execute(orgId);
    default:
      throw new HttpException(400, 'ORG_OPERATION_UNKNOWN', 'unsupported operation');
  }
}

async function listIssuesRead(
  orgId: string,
  operation: Extract<WorkerOrgOperation, { kind: 'issue.list' }>,
  actors: ActorDirectoryPort,
  issues: WorkerIssueReadOperations,
): Promise<unknown> {
  const assigneeActorId = await listAssigneeActorId(orgId, operation, actors);
  if (assigneeActorId === null) {
    return { items: [] };
  }
  return issues.listIssues.execute({
    orgId,
    ...(operation.boardId ? { boardId: operation.boardId } : {}),
    ...(assigneeActorId !== undefined ? { assigneeActorId } : {}),
    ...(operation.assigneeKind !== undefined ? { assigneeKind: operation.assigneeKind } : {}),
    ...(operation.query !== undefined ? { query: operation.query } : {}),
    includeArchived: operation.includeArchived === true,
  });
}

async function previewIssueRead(
  orgId: string,
  context: WorkerOperationRunContext,
  operation: Extract<
    WorkerOrgOperation,
    { kind: 'issue.previewBoardRule' } | { kind: 'issue.previewMove' }
  >,
  issues: WorkerIssueReadOperations,
): Promise<unknown> {
  const preview =
    operation.kind === 'issue.previewBoardRule'
      ? await issues.previewBoardRules.execute({
          orgId,
          issueId: operation.issueId,
          actorAgentId: context.actorAgentId,
          ...(operation.boardId !== undefined ? { boardId: operation.boardId } : {}),
          rule: operation.body.rule,
          ...(operation.body.ruleId !== undefined ? { ruleId: operation.body.ruleId } : {}),
        })
      : await issues.previewBoardRules.execute({
          orgId,
          issueId: operation.issueId,
          actorAgentId: context.actorAgentId,
          ...(operation.body.statusKey !== undefined
            ? { statusKey: operation.body.statusKey }
            : {}),
          ...(operation.body.assigneeActorId !== undefined
            ? { assigneeActorId: operation.body.assigneeActorId }
            : {}),
          ...(operation.body.assigneeAgentId !== undefined
            ? { assigneeAgentId: operation.body.assigneeAgentId }
            : {}),
        });
  return preview.preview;
}

async function listAssigneeActorId(
  orgId: string,
  operation: Extract<WorkerOrgOperation, { kind: 'issue.list' }>,
  actors: ActorDirectoryPort,
): Promise<string | null | undefined> {
  if (operation.assigneeActorId !== undefined) {
    return operation.assigneeActorId;
  }
  if (operation.assigneeAgentId === undefined) {
    return undefined;
  }
  const actor = await actors.findByRef(orgId, 'agent', operation.assigneeAgentId);
  return actor?.id ?? null;
}
