import { Injectable } from '@harnesys/brix';
import type {
  StartIssueWorkflowRunBody,
  WorkflowRun,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
} from '@harnesys/contracts';
import type { Principal } from '../../../domain/identity/principal.ts';
import { toWorkflowRunPublic } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowActorResolver } from './workflow-actor.resolver.ts';
import { WorkflowRunLauncher } from './workflow-run-launcher.ts';

export interface IssueWorkflowRunContext {
  issueId: string;
  boardId?: string;
  ruleId?: string;
  step?: string;
  phase?: 'gate' | 'effect';
  requestedStatus?: string;
  /** Snapshot exposed to workflow expressions as `inputs.issue` when absent from inputs. */
  issueSnapshot?: Record<string, unknown>;
  origin?: Extract<WorkflowRunOrigin, 'issue' | 'board_rule'>;
}

export interface StartIssueWorkflowRunRequest {
  orgId: string;
  context: IssueWorkflowRunContext;
  body: StartIssueWorkflowRunBody;
  principal?: Principal;
}

/**
 * Backend for starting a workflow run from an issue card or a board rule.
 * The issues controller (IS) exposes POST /api/orgs/:orgId/issues/:issueId/workflow-runs
 * and delegates here; rule firing passes origin 'board_rule' with ruleId/step.
 */
@Injectable()
export class StartIssueWorkflowRunUseCase {
  constructor(
    private readonly launcher: WorkflowRunLauncher,
    private readonly actors: WorkflowActorResolver,
  ) {}

  async execute(request: StartIssueWorkflowRunRequest): Promise<{ run: WorkflowRun }> {
    const initiator =
      request.principal?.kind === 'user'
        ? await this.actors.refOfUser(request.orgId, request.principal.userId)
        : null;
    const origin = request.context.origin ?? 'issue';
    const originRef: WorkflowRunOriginRef = {
      issueId: request.context.issueId,
      ...(request.context.boardId === undefined ? {} : { boardId: request.context.boardId }),
      ...(request.context.ruleId === undefined ? {} : { ruleId: request.context.ruleId }),
      ...(request.context.step === undefined ? {} : { step: request.context.step }),
    };
    const inputs =
      request.context.issueSnapshot === undefined
        ? request.body.inputs
        : request.body.inputs.issue === undefined
          ? { ...request.body.inputs, issue: request.context.issueSnapshot }
          : request.body.inputs;
    const record = await this.launcher.launch({
      orgId: request.orgId,
      workflowId: request.body.workflowId,
      ...(request.body.versionId === undefined ? {} : { versionId: request.body.versionId }),
      inputs,
      origin,
      originRef,
      ...(request.body.idempotencyKey === undefined
        ? {}
        : { idempotencyKey: request.body.idempotencyKey }),
      ...(request.body.budget === undefined ? {} : { budget: request.body.budget }),
      ...(request.body.confirm === undefined ? {} : { confirm: request.body.confirm }),
      initiator,
    });
    return { run: toWorkflowRunPublic(record) };
  }
}
