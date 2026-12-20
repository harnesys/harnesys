import { Inject, Injectable } from '@harnesys/brix';
import type {
  InstantiateWorkflowTemplateBody,
  WorkflowDefinition,
  WorkflowTemplate,
} from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowTemplateNotFound } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import {
  BundledWorkflowTemplatesPort,
  WorkflowTemplateRepositoryPort,
} from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import {
  appendWorkflowAudit,
  createWorkflowDraft,
  eventVersionIdOf,
} from '../definitions/workflow.helpers.ts';

export interface InstantiateWorkflowTemplateRequest {
  orgId: string;
  templateId: string;
  principal: UserPrincipal;
  body: InstantiateWorkflowTemplateBody;
}

@Injectable()
export class InstantiateWorkflowTemplateUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly orgTemplates: WorkflowTemplateRepositoryPort,
    private readonly bundledTemplates: BundledWorkflowTemplatesPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly actors: WorkflowActorRefPort,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {}

  async execute(request: InstantiateWorkflowTemplateRequest): Promise<WorkflowDefinition> {
    const template = await this.findTemplate(request.orgId, request.templateId);
    const definition = await createWorkflowDraft(
      {
        repository: this.repository,
        validator: this.validator,
        actors: this.actors,
      },
      {
        orgId: request.orgId,
        principal: request.principal,
        name: request.body.name ?? template.name,
        slug: request.body.slug,
        description: request.body.description ?? template.description,
        tags: request.body.tags ?? template.tags,
        spec: request.body.specOverride ?? template.spec,
      },
    );
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_instantiated_from_template',
      resource: definition.id,
      at: definition.updatedAt,
    });
    this.events?.emit({
      type: 'definition',
      action: 'instantiated',
      orgId: request.orgId,
      workflowId: definition.id,
      definition,
      ...(definition.draft === undefined || definition.draft === null
        ? {}
        : { version: definition.draft }),
      ...eventVersionIdOf(definition),
      at: definition.updatedAt,
    });
    return definition;
  }

  private async findTemplate(orgId: string, templateId: string): Promise<WorkflowTemplate> {
    if (!templateId.startsWith('bundled:')) {
      const orgTemplate = await this.orgTemplates.getTemplate(orgId, templateId);
      if (orgTemplate !== null) {
        return orgTemplate;
      }
    }
    const bundled = await this.bundledTemplates.list();
    const found = bundled.find((template) => template.id === templateId);
    if (found !== undefined) {
      return found;
    }
    throw new WorkflowTemplateNotFound(templateId);
  }
}
