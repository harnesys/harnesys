import type { WorkflowDefinition, WorkflowTemplate, WorkflowVersion } from '@harnesys/contracts';
import type {
  EventsWatchWorkflowsFrame,
  EventsWatchWorkflowsFrameAction,
} from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import {
  workflowQueryKey,
  workflowsQueryKey,
  workflowTemplatesQueryKey,
  workflowVersionsQueryKey,
} from '@/shared/api/workflows';
import { isWorkflowVersion } from './workflow-watch-shared';

export {
  applyWorkflowHumanTaskToRunCache,
  applyWorkflowRunsWatchFrame,
  applyWorkflowRunUpdate,
  syncWorkflowRunDetailCache,
  upsertWorkflowHumanTaskInCache,
  upsertWorkflowStepInRunCache,
} from './workflow-watch-runs';

function sortDefinitions(items: readonly WorkflowDefinition[]): WorkflowDefinition[] {
  return [...items].sort(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id),
  );
}

function sortVersions(items: readonly WorkflowVersion[]): WorkflowVersion[] {
  return [...items].sort((left, right) => right.versionNumber - left.versionNumber);
}

function sortTemplates(items: readonly WorkflowTemplate[]): WorkflowTemplate[] {
  return [...items].sort((left, right) => {
    if (left.source !== right.source) {
      return left.source === 'bundled' ? -1 : 1;
    }
    return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
  });
}

/** Applies a complete definition/template watch frame directly to the query cache. */
export function applyWorkflowsWatchFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  if (frame.kind === 'template') {
    applyTemplateFrame(queryClient, orgId, frame);
    return;
  }
  applyDefinitionFrame(queryClient, orgId, frame);
}

function applyDefinitionFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  const workflowId = frame.workflowId ?? frame.definition?.id;
  if (workflowId === undefined) {
    return;
  }
  const applyList = (listKey: readonly unknown[], includeArchived: boolean): void => {
    if (queryClient.getQueryData<WorkflowDefinition[]>(listKey) === undefined) {
      return;
    }
    queryClient.setQueryData<WorkflowDefinition[]>(listKey, (current) => {
      if (!Array.isArray(current)) {
        return current;
      }
      const removed =
        frame.action === 'deleted' || (frame.action === 'archived' && !includeArchived);
      if (removed) {
        return current.filter((item) => item.id !== workflowId);
      }
      const definition = frame.definition;
      if (definition === undefined) {
        return current;
      }
      const archived = definition.status === 'archived' || (definition.archivedAt ?? null) !== null;
      if (archived && !includeArchived) {
        return current.filter((item) => item.id !== workflowId);
      }
      const next = current.some((item) => item.id === definition.id)
        ? current.map((item) => (item.id === definition.id ? definition : item))
        : [definition, ...current];
      return sortDefinitions(next);
    });
  };
  applyList(workflowsQueryKey(orgId), false);
  applyList(workflowsQueryKey(orgId, true), true);
  if (frame.action === 'deleted') {
    if (queryClient.getQueryData(workflowQueryKey(orgId, workflowId)) !== undefined) {
      queryClient.removeQueries({ queryKey: workflowQueryKey(orgId, workflowId), exact: true });
    }
    if (queryClient.getQueryData(workflowVersionsQueryKey(orgId, workflowId)) !== undefined) {
      queryClient.removeQueries({
        queryKey: workflowVersionsQueryKey(orgId, workflowId),
        exact: true,
      });
    }
    return;
  }
  if (frame.definition !== undefined) {
    queryClient.setQueryData(workflowQueryKey(orgId, workflowId), frame.definition);
  }
  applyVersionsFrame(queryClient, orgId, workflowId, frame);
}

function applyVersionsFrame(
  queryClient: QueryClient,
  orgId: string,
  workflowId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  const replacements = frame.versions;
  const candidates = replacements ?? [
    frame.version,
    frame.definition?.draft,
    frame.definition?.activeVersion,
  ];
  const upserts: WorkflowVersion[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!isWorkflowVersion(candidate) || seen.has(candidate.id)) {
      continue;
    }
    seen.add(candidate.id);
    upserts.push(candidate);
  }
  if (replacements === undefined && upserts.length === 0) {
    return;
  }
  const listKey = workflowVersionsQueryKey(orgId, workflowId);
  if (queryClient.getQueryData<WorkflowVersion[]>(listKey) !== undefined) {
    queryClient.setQueryData<WorkflowVersion[]>(listKey, (current) => {
      if (!Array.isArray(current)) {
        return current;
      }
      if (replacements !== undefined) {
        return sortVersions(replacements);
      }
      let next = current;
      for (const version of upserts) {
        next = next.some((item) => item.id === version.id)
          ? next.map((item) => (item.id === version.id ? version : item))
          : [...next, version];
      }
      return sortVersions(next);
    });
  }
  const byId = new Map(upserts.map((version) => [version.id, version] as const));
  for (const query of queryClient.getQueryCache().findAll({ queryKey: listKey })) {
    if (query.queryKey.length === listKey.length) {
      continue;
    }
    const data = query.state.data;
    if (!isWorkflowVersion(data)) {
      continue;
    }
    const next = byId.get(data.id);
    if (next !== undefined) {
      queryClient.setQueryData(query.queryKey, next);
    }
  }
}

function applyTemplateFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  const templateId = frame.templateId ?? frame.template?.id;
  if (templateId === undefined) {
    return;
  }
  for (const query of queryClient
    .getQueryCache()
    .findAll({ queryKey: workflowTemplatesQueryKey(orgId) })) {
    if (!Array.isArray(query.state.data)) {
      continue;
    }
    const key = query.queryKey;
    queryClient.setQueryData<WorkflowTemplate[]>(key, (current) => {
      if (!Array.isArray(current)) {
        return current;
      }
      if (frame.action === 'template_deleted') {
        return current.filter((item) => item.id !== templateId);
      }
      const template = frame.template;
      if (template === undefined) {
        return current;
      }
      const next = current.some((item) => item.id === template.id)
        ? current.map((item) => (item.id === template.id ? template : item))
        : [...current, template];
      return sortTemplates(next);
    });
  }
}

export function applyWorkflowDefinitionMutation(
  queryClient: QueryClient,
  orgId: string,
  definition: WorkflowDefinition,
  options?: {
    action?: EventsWatchWorkflowsFrameAction;
    version?: WorkflowVersion;
    versions?: WorkflowVersion[];
  },
): void {
  applyWorkflowsWatchFrame(queryClient, orgId, {
    orgId,
    kind: 'definition',
    action: options?.action ?? 'updated',
    workflowId: definition.id,
    definition,
    ...(options?.version === undefined ? {} : { version: options.version }),
    ...(options?.versions === undefined ? {} : { versions: options.versions }),
    updatedAt: definition.updatedAt,
  });
}

export function applyWorkflowDeletedMutation(
  queryClient: QueryClient,
  orgId: string,
  workflowId: string,
  updatedAt: string = new Date().toISOString(),
): void {
  applyWorkflowsWatchFrame(queryClient, orgId, {
    orgId,
    kind: 'definition',
    action: 'deleted',
    workflowId,
    updatedAt,
  });
}

export function applyWorkflowTemplateMutation(
  queryClient: QueryClient,
  orgId: string,
  template: WorkflowTemplate,
): void {
  applyWorkflowsWatchFrame(queryClient, orgId, {
    orgId,
    kind: 'template',
    action: 'template_created',
    templateId: template.id,
    template,
    updatedAt: template.updatedAt ?? new Date().toISOString(),
  });
}
