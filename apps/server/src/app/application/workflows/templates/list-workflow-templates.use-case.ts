import { Injectable } from '@harnesys/brix';
import type { ListWorkflowTemplatesQuery, WorkflowTemplate } from '@harnesys/contracts';
import {
  type BundledWorkflowTemplatesPort,
  type WorkflowTemplateRepositoryPort,
} from '../../../domain/workflow/definition/workflow-template.repository.port.ts';

export interface ListWorkflowTemplatesRequest {
  orgId: string;
  query: ListWorkflowTemplatesQuery;
}

function matchesQuery(template: WorkflowTemplate, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  if (template.name.toLowerCase().includes(needle)) {
    return true;
  }
  if (template.description.toLowerCase().includes(needle)) {
    return true;
  }
  if (template.spec.meta.name.toLowerCase().includes(needle)) {
    return true;
  }
  return template.tags.some((tag) => tag.toLowerCase().includes(needle));
}

function sortTemplates(templates: readonly WorkflowTemplate[]): WorkflowTemplate[] {
  return [...templates].sort((left, right) => {
    const byName = left.name.localeCompare(right.name);
    return byName !== 0 ? byName : left.id.localeCompare(right.id);
  });
}

@Injectable()
export class ListWorkflowTemplatesUseCase {
  constructor(
    private readonly orgTemplates: WorkflowTemplateRepositoryPort,
    private readonly bundledTemplates: BundledWorkflowTemplatesPort,
  ) {}

  async execute(request: ListWorkflowTemplatesRequest): Promise<WorkflowTemplate[]> {
    const [bundled, org] = await Promise.all([
      this.bundledTemplates.list(),
      this.orgTemplates.listTemplates(request.orgId),
    ]);
    const combined = [...sortTemplates(bundled), ...sortTemplates(org)];
    return combined.filter((template) => {
      if (request.query.query !== undefined && !matchesQuery(template, request.query.query)) {
        return false;
      }
      if (request.query.tag !== undefined && !template.tags.includes(request.query.tag)) {
        return false;
      }
      return true;
    });
  }
}
