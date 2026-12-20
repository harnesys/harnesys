import { Inject, Injectable } from '@harnesys/brix';
import type { CreateWorkflowBody, WorkflowDefinition } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { appendWorkflowAudit, createWorkflowDraft, eventVersionIdOf } from './workflow.helpers.ts';

export interface CreateWorkflowRequest {
  orgId: string;
  principal: UserPrincipal;
  body: CreateWorkflowBody;
}

@Injectable()
export class CreateWorkflowUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly actors: WorkflowActorRefPort,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {}

  async execute(request: CreateWorkflowRequest): Promise<WorkflowDefinition> {
    const definition = await createWorkflowDraft(
      {
        repository: this.repository,
        validator: this.validator,
        actors: this.actors,
      },
      {
        orgId: request.orgId,
        principal: request.principal,
        name: request.body.name,
        slug: request.body.slug,
        description: request.body.description,
        tags: request.body.tags,
        spec: request.body.spec,
      },
    );
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_created',
      resource: definition.id,
      at: definition.updatedAt,
    });
    this.events?.emit({
      type: 'definition',
      action: 'created',
      orgId: request.orgId,
      workflowId: definition.id,
      definition,
      ...eventVersionIdOf(definition),
      at: definition.updatedAt,
    });
    return definition;
  }
}
