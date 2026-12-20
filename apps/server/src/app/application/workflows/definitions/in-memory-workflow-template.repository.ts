import { type WorkflowTemplate, WorkflowTemplateSchema } from '@harnesys/contracts';
import {
  type CreateWorkflowTemplateRecord,
  WorkflowTemplateRepositoryPort,
} from '../../../domain/workflow/definition/workflow-template.repository.port.ts';

interface StoredTemplate {
  orgId: string;
  template: WorkflowTemplate;
}

/** Test/support repository; production binding uses the SQL adapter after G2. */
export class InMemoryWorkflowTemplateRepository extends WorkflowTemplateRepositoryPort {
  private readonly templates = new Map<string, StoredTemplate>();

  private key(orgId: string, templateId: string): string {
    return `${orgId}:${templateId}`;
  }

  override async listTemplates(orgId: string): Promise<WorkflowTemplate[]> {
    return [...this.templates.values()]
      .filter((entry) => entry.orgId === orgId)
      .map((entry) => structuredClone(entry.template))
      .sort(
        (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
      );
  }

  override async getTemplate(orgId: string, templateId: string): Promise<WorkflowTemplate | null> {
    const entry = this.templates.get(this.key(orgId, templateId));
    return entry === undefined ? null : structuredClone(entry.template);
  }

  override async createTemplate(
    orgId: string,
    input: CreateWorkflowTemplateRecord,
  ): Promise<WorkflowTemplate> {
    const template = WorkflowTemplateSchema.parse({
      id: input.id,
      source: 'org',
      name: input.name,
      description: input.description,
      tags: input.tags,
      spec: input.spec,
      createdBy: input.createdBy,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
    });
    this.templates.set(this.key(orgId, template.id), {
      orgId,
      template,
    });
    return structuredClone(template);
  }
}
