import type { ActorRef, WorkflowSpec, WorkflowTemplate } from '@harnesys/contracts';

export interface CreateWorkflowTemplateRecord {
  id: string;
  name: string;
  description: string;
  tags: string[];
  spec: WorkflowSpec;
  createdBy: ActorRef | null;
  createdAt: string;
  updatedAt: string;
}

export abstract class WorkflowTemplateRepositoryPort {
  abstract listTemplates(orgId: string): Promise<WorkflowTemplate[]>;
  abstract getTemplate(orgId: string, templateId: string): Promise<WorkflowTemplate | null>;
  abstract createTemplate(
    orgId: string,
    input: CreateWorkflowTemplateRecord,
  ): Promise<WorkflowTemplate>;
}

export abstract class BundledWorkflowTemplatesPort {
  abstract list(): Promise<WorkflowTemplate[]>;
}
