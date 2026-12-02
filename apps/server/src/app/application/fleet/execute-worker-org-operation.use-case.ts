import {
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@harnesys/brix';
import type {
  WorkerOrgOperation,
  WorkerOrgOperationBody,
  WorkerOrgOperationResponse,
} from '@harnesys/contracts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { WorkerOrgOperationReceiptPort } from '../../domain/fleet/worker-org-operation-receipt.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { type NodePrincipal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { issueToolsDeps } from '../../infra/runtime/packs/issue-tools.holder.ts';
import { hashNodeToken } from './hash-node-token.ts';

export interface ExecuteWorkerOrgOperationInput {
  orgId: string;
  bearerToken: string;
  body: WorkerOrgOperationBody;
}

export interface WorkerOperationRunContext {
  actorAgentId: string;
  threadId: string;
}

@Injectable()
export class ExecuteWorkerOrgOperationUseCase {
  constructor(
    private readonly nodes: NodeRepository,
    private readonly claims: EventClaimPort,
    private readonly receipts: WorkerOrgOperationReceiptPort,
    private readonly executor: LocalExecutorPort,
  ) {}

  async execute(input: ExecuteWorkerOrgOperationInput): Promise<WorkerOrgOperationResponse> {
    const token = input.bearerToken.trim();
    if (!token) {
      throw new UnauthorizedException('node token required');
    }
    const row = await this.nodes.findByTokenHash(input.orgId, hashNodeToken(token));
    if (!row) {
      throw new UnauthorizedException('node unauthorized');
    }
    const principal: NodePrincipal = { kind: 'node', nodeId: row.id, orgId: input.orgId };
    if (!authorize(principal, 'run.execute')) {
      throw new ForbiddenException('run.execute action is required for nodes');
    }
    const claim = await this.claims.findByRun(input.orgId, input.body.runId);
    const now = new Date().toISOString();
    if (!claim || claim.nodeId !== row.id || claim.doneAt !== null || claim.leaseUntil <= now) {
      throw new HttpException(
        403,
        'ORG_OPERATION_FORBIDDEN',
        'Worker org operation requires active lease ownership',
        { runId: input.body.runId, operationId: input.body.operationId },
      );
    }
    const existing = await this.receipts.find(
      input.orgId,
      input.body.runId,
      input.body.operationId,
    );
    if (existing !== null) {
      return { operationId: input.body.operationId, result: existing };
    }
    const context = await this.runContext(input.orgId, input.body.runId);
    const result = await Promise.resolve(this.dispatch(input.orgId, context, input.body.operation));
    const saved = await this.receipts.save(
      input.orgId,
      input.body.runId,
      input.body.operationId,
      result,
    );
    return { operationId: input.body.operationId, result: saved };
  }

  private async runContext(orgId: string, runId: string): Promise<WorkerOperationRunContext> {
    const lifecycle = await this.executor.lifecycle(orgId);
    const run = await lifecycle.get(runId);
    if (!run) {
      throw new HttpException(404, 'RUN_NOT_FOUND', `run not found: ${runId}`);
    }
    if (!run.agentId) {
      throw new HttpException(404, 'AGENT_NOT_FOUND', `run ${runId} has no agent`);
    }
    return { actorAgentId: run.agentId, threadId: run.threadId };
  }

  private dispatch(
    orgId: string,
    context: WorkerOperationRunContext,
    operation: WorkerOrgOperation,
  ): unknown {
    if (operation.kind.startsWith('issue.')) {
      return this.dispatchIssue(orgId, context, operation);
    }
    throw new HttpException(400, 'ORG_OPERATION_UNKNOWN', 'unsupported operation');
  }

  private dispatchIssue(
    orgId: string,
    context: WorkerOperationRunContext,
    operation: WorkerOrgOperation,
  ): unknown {
    const actorAgentId = context.actorAgentId;
    const issues = issueToolsDeps();
    if (!issues) {
      throw new HttpException(503, 'ISSUE_TOOLS_UNAVAILABLE', 'issue tools are not wired');
    }
    switch (operation.kind) {
      case 'issue.listBoards':
        return issues.listBoards.execute(orgId);
      case 'issue.listSources':
        return issues.listSources.execute({ orgId, surfaceHostId: null });
      case 'issue.list':
        return issues.listIssues.execute({
          orgId,
          ...(operation.boardId ? { boardId: operation.boardId } : {}),
          includeArchived: operation.includeArchived === true,
        });
      case 'issue.get':
        return issues.getIssue.execute({ orgId, issueId: operation.issueId });
      case 'issue.create':
        return issues.createIssue.execute({ orgId, actorAgentId, body: operation.body });
      case 'issue.update':
        return issues.updateIssue.execute({
          orgId,
          issueId: operation.issueId,
          actorAgentId,
          body: operation.body,
        });
      case 'issue.archive':
        return issues.setIssueArchive.execute({
          orgId,
          issueId: operation.issueId,
          archived: operation.archived,
        });
      case 'issue.status':
        return issues.updateStatus.execute({
          orgId,
          issueId: operation.issueId,
          actorAgentId,
          body: operation.body,
        });
      case 'issue.nudge':
        return issues.nudgeIssue.execute({ orgId, issueId: operation.issueId, actorAgentId });
      case 'issue.redispatch':
        return issues.redispatchIssue.execute({
          orgId,
          issueId: operation.issueId,
          body: operation.agentId ? { agentId: operation.agentId } : {},
        });
      case 'issue.comment':
        return issues.addComment.execute({
          orgId,
          issueId: operation.issueId,
          authorType: 'agent',
          authorAgentId: actorAgentId,
          body: operation.body,
        });
      case 'issue.addDependency':
        return issues.addDependency.execute({
          orgId,
          issueId: operation.issueId,
          body: operation.body,
        });
      case 'issue.removeDependency':
        return issues.removeDependency.execute({
          orgId,
          issueId: operation.issueId,
          dependsOnIssueId: operation.dependsOnIssueId,
        });
      case 'issue.addSourceAttachment':
        return issues.addSourceAttachment.execute({
          orgId,
          issueId: operation.issueId,
          threadId: context.threadId,
          body: operation.body,
        });
      case 'issue.listLabels':
        return issues.listLabels.execute(orgId);
      case 'issue.createLabel':
        return issues.createLabel.execute({ orgId, body: operation.body });
      case 'issue.createBoard':
        return issues.createBoard.execute({ orgId, body: operation.body });
      case 'issue.updateBoard':
        return issues.updateBoard.execute({
          orgId,
          boardId: operation.boardId,
          body: operation.body,
        });
      case 'issue.deleteBoard':
        return issues.deleteBoard.execute({ orgId, boardId: operation.boardId });
      case 'issue.deleteLabel':
        return issues.deleteLabel.execute({ orgId, labelId: operation.labelId });
      case 'issue.saveBoardRule':
        return issues.saveBoardRule.execute({
          orgId,
          boardId: operation.boardId,
          ...(operation.ruleId !== undefined ? { ruleId: operation.ruleId } : {}),
          input: operation.body,
        });
      case 'issue.deleteBoardRule':
        return issues.removeBoardRule.execute({
          orgId,
          boardId: operation.boardId,
          ruleId: operation.ruleId,
        });
      default:
        throw new HttpException(400, 'ORG_OPERATION_UNKNOWN', 'unsupported operation');
    }
  }
}
