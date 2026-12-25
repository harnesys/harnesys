import type { ListWorkflowsQuery, WorkflowDefinition } from '@harnesys/contracts';
import type { z } from 'zod';
import type { WorkflowToolsDeps } from './definition-actions.ts';
import { ListWorkflowsToolInputSchema, WORKFLOW_LIST_SORTS } from './schemas.ts';
import { invalidWorkflowInput } from './tool-input.ts';

type WorkflowListSort = (typeof WORKFLOW_LIST_SORTS)[number];

function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareIds(a: { id: string }, b: { id: string }): number {
  return compareStrings(a.id, b.id);
}

function compareTimestamps(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
    return ta < tb ? -1 : 1;
  }
  return compareStrings(a, b);
}

function sortWorkflowDefinitions(
  items: readonly WorkflowDefinition[],
  sort: WorkflowListSort,
): WorkflowDefinition[] {
  return [...items].sort((a, b) => {
    let primary = 0;
    switch (sort) {
      case 'updated_desc':
        primary = compareTimestamps(b.updatedAt, a.updatedAt);
        break;
      case 'updated_asc':
        primary = compareTimestamps(a.updatedAt, b.updatedAt);
        break;
      case 'created_desc':
        primary = compareTimestamps(b.createdAt, a.createdAt);
        break;
      case 'created_asc':
        primary = compareTimestamps(a.createdAt, b.createdAt);
        break;
      case 'name_asc':
        primary =
          compareStrings(a.name.toLowerCase(), b.name.toLowerCase()) ||
          compareStrings(a.name, b.name);
        break;
      case 'name_desc':
        primary =
          compareStrings(b.name.toLowerCase(), a.name.toLowerCase()) ||
          compareStrings(b.name, a.name);
        break;
    }
    return primary !== 0 ? primary : compareIds(a, b);
  });
}

function toWorkflowQuery(input: z.infer<typeof ListWorkflowsToolInputSchema>): ListWorkflowsQuery {
  const query: ListWorkflowsQuery = {};
  if (input.query !== undefined) {
    query.query = input.query;
  }
  if (input.tag !== undefined) {
    query.tag = input.tag;
  }
  if (input.status !== undefined) {
    query.status = input.status;
  }
  return query;
}

export async function executeWorkflowList(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const scope = deps.resolveScope();
  const parsed = ListWorkflowsToolInputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
  }
  const input = parsed.data;
  const response = await deps.port.listWorkflows(scope, toWorkflowQuery(input));
  const sorted = sortWorkflowDefinitions(response.items, input.sort);
  const total = sorted.length;
  const page = sorted.slice(input.offset, input.offset + input.limit);
  const items = input.detail ? page : page.map(workflowSummary);
  const hasMore = input.offset + input.limit < total;
  return {
    items,
    count: items.length,
    total,
    offset: input.offset,
    limit: input.limit,
    ...(hasMore ? { nextOffset: input.offset + input.limit } : {}),
  };
}

function workflowSummary(item: WorkflowDefinition) {
  return {
    id: item.id,
    slug: item.slug,
    name: item.name,
    description: item.description,
    tags: item.tags,
    status: item.status,
    activeVersionId: item.activeVersionId,
    draftVersionId: item.draftVersionId,
    latestVersionNumber: item.latestVersionNumber,
    versionCount: item.versionCount,
    runCount: item.runCount,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}
