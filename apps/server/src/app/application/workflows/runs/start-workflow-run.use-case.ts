import { Injectable } from '@harnesys/brix';
import type { StartWorkflowRunBody, WorkflowRun } from '@harnesys/contracts';
import type { Principal } from '../../../domain/identity/principal.ts';
import { toWorkflowRunPublic } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowActorResolver } from './workflow-actor.resolver.ts';
import { WorkflowRunLauncher } from './workflow-run-launcher.ts';

export interface StartWorkflowRunRequest {
  orgId: string;
  body: StartWorkflowRunBody;
  principal?: Principal;
}

@Injectable()
export class StartWorkflowRunUseCase {
  constructor(
    private readonly launcher: WorkflowRunLauncher,
    private readonly actors: WorkflowActorResolver,
  ) {}

  async execute(request: StartWorkflowRunRequest): Promise<{ run: WorkflowRun }> {
    const initiator =
      request.principal?.kind === 'user'
        ? await this.actors.refOfUser(request.orgId, request.principal.userId)
        : null;
    const record = await this.launcher.launch({
      orgId: request.orgId,
      workflowId: request.body.workflowId,
      ...(request.body.versionId === undefined ? {} : { versionId: request.body.versionId }),
      inputs: request.body.inputs,
      origin: request.body.origin ?? 'api',
      ...(request.body.originRef === undefined ? {} : { originRef: request.body.originRef }),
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
