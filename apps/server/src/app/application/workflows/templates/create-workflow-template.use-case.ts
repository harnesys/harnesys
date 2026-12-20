import { Inject, Injectable } from '@harnesys/brix';
import type { CreateWorkflowTemplateBody, WorkflowTemplate } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { WorkflowTemplateRepositoryPort } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import { appendWorkflowAudit, assertValidWorkflowSpec } from '../definitions/workflow.helpers.ts';

export interface CreateWorkflowTemplateRequest {
  orgId: string;
  principal: UserPrincipal;
  body: CreateWorkflowTemplateBody;
}

@Injectable()
export class CreateWorkflowTemplateUseCase {
  constructor(
    private readonly templates: WorkflowTemplateRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly actors: WorkflowActorRefPort,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {}

  async execute(request: CreateWorkflowTemplateRequest): Promise<WorkflowTemplate> {
    const spec = await assertValidWorkflowSpec(this.validator, request.body.spec);
    const actor = await this.actors.resolveUserActorRef(request.orgId, request.principal.userId);
    const now = new Date().toISOString();
    const template = await this.templates.createTemplate(request.orgId, {
      id: crypto.randomUUID(),
      name: request.body.name.trim(),
      description: request.body.description ?? '',
      tags: request.body.tags ?? [],
      spec,
      createdBy: actor,
      createdAt: now,
      updatedAt: now,
    });
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_template_created',
      resource: template.id,
      at: now,
    });
    this.events?.emit({
      type: 'template',
      action: 'template_created',
      orgId: request.orgId,
      templateId: template.id,
      template,
      at: now,
    });
    return template;
  }
}
