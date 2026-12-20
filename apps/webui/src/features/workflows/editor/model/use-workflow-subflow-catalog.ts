import type { WorkflowDefinition, WorkflowSpec, WorkflowVersion } from '@harnesys/contracts';
import { useQueries } from '@tanstack/react-query';
import {
  type WorkflowSubflowCatalog,
  type WorkflowSubflowSource,
  workflowInlineSourceKey,
} from '@/features/workflows/common';
import { getWorkflowVersion, workflowVersionsQueryKey } from '@/shared/api/workflows';
import {
  buildWorkflowSubflowCatalog,
  collectWorkflowSubflowVersionRequests,
} from './workflow-subflow-catalog';

export function useWorkflowSubflowCatalog(
  orgId: string,
  spec: WorkflowSpec | null,
  definitions: readonly WorkflowDefinition[],
): WorkflowSubflowCatalog {
  const requests = collectWorkflowSubflowVersionRequests(spec, definitions);
  const queries = useQueries({
    queries: requests.map((request) => ({
      queryKey: [...workflowVersionsQueryKey(orgId, request.workflowId), request.versionId],
      queryFn: () => getWorkflowVersion(orgId, request.workflowId, request.versionId),
      enabled: Boolean(orgId && request.workflowId && request.versionId),
    })),
  });
  const loadedVersions = queries
    .map((query) => query.data)
    .filter((version): version is WorkflowVersion => version !== undefined);
  const catalog = buildWorkflowSubflowCatalog({ definitions, versions: loadedVersions });
  if (requests.length === 0) {
    return catalog;
  }
  const names = new Map(definitions.map((definition) => [definition.id, definition.name] as const));
  const merged: Record<string, WorkflowSubflowSource | undefined> = { ...catalog };
  for (let index = 0; index < requests.length; index += 1) {
    const request = requests[index];
    if (request === undefined) {
      continue;
    }
    const key = workflowInlineSourceKey(request.workflowId, request.versionId);
    if (merged[key] !== undefined) {
      continue;
    }
    const name = names.get(request.workflowId);
    const query = queries[index];
    merged[key] = {
      workflowId: request.workflowId,
      versionId: request.versionId,
      ...(name === undefined ? {} : { name }),
      spec: null,
      availability: query?.isError === true ? 'missing' : 'unpublished',
      message:
        query?.isError === true
          ? 'Referenced workflow version is not available'
          : 'Loading referenced workflow version…',
    };
  }
  return merged;
}
