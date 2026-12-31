import type { WorkflowDefinition, WorkflowSpec, WorkflowVersion } from '@harnesys/contracts';
import type { WorkflowSubflowCatalog, WorkflowSubflowSource } from '@/features/workflows/common';
import { collectWorkflowSubflowRefs } from '../../library/model/workflow-tree';

export interface WorkflowSubflowVersionRequest {
  workflowId: string;
  versionId: string;
}

export const SUBFLOW_ACTIVE_VERSION_VALUE = '__active_published__';

export interface SubflowVersionOption {
  value: string;
  label: string;
}

export function subflowVersionSelectValue(versionId: string | undefined): string {
  return versionId ?? SUBFLOW_ACTIVE_VERSION_VALUE;
}

export function subflowVersionIdFromSelectValue(value: string): string | undefined {
  return value === SUBFLOW_ACTIVE_VERSION_VALUE ? undefined : value;
}

export function subflowVersionOptions(
  versions: readonly Pick<WorkflowVersion, 'id' | 'versionNumber' | 'status'>[],
  currentVersionId: string | undefined,
  options: { loading?: boolean } = {},
): SubflowVersionOption[] {
  const published = versions
    .filter((version) => version.status === 'published')
    .sort((left, right) => right.versionNumber - left.versionNumber);
  const items: SubflowVersionOption[] = [
    { value: SUBFLOW_ACTIVE_VERSION_VALUE, label: 'Active published version' },
    ...published.map((version) => ({
      value: version.id,
      label: `v${version.versionNumber}`,
    })),
  ];
  if (
    currentVersionId !== undefined &&
    !published.some((version) => version.id === currentVersionId)
  ) {
    const current = versions.find((version) => version.id === currentVersionId);
    let label: string;
    if (current !== undefined) {
      label = `v${current.versionNumber} — not published`;
    } else if (options.loading === true) {
      label = `Pinned version ${currentVersionId.slice(0, 8)}…`;
    } else {
      label = `Unknown version ${currentVersionId.slice(0, 8)}…`;
    }
    items.push({ value: currentVersionId, label });
  }
  return items;
}

function publishedSource(
  definition: WorkflowDefinition,
  version: WorkflowVersion,
): WorkflowSubflowSource {
  return {
    workflowId: definition.id,
    versionId: version.id,
    name: definition.name,
    spec: version.spec,
    availability: version.status === 'published' ? 'available' : 'draft',
  };
}

export function buildWorkflowSubflowCatalog(input: {
  definitions: readonly WorkflowDefinition[];
  versions?: readonly WorkflowVersion[];
}): WorkflowSubflowCatalog {
  const catalog: Record<string, WorkflowSubflowSource> = {};
  const nameById = new Map(input.definitions.map((entry) => [entry.id, entry.name] as const));
  for (const definition of input.definitions) {
    if (definition.activeVersion !== null && definition.activeVersion !== undefined) {
      const source = publishedSource(definition, definition.activeVersion);
      catalog[definition.id] = source;
      catalog[`${definition.id}:${definition.activeVersion.id}`] = source;
    }
    if (definition.draft !== null && definition.draft !== undefined) {
      const source = publishedSource(definition, definition.draft);
      catalog[`${definition.id}:${definition.draft.id}`] = source;
      if (catalog[definition.id] === undefined) {
        catalog[definition.id] = source;
      }
    }
    if (catalog[definition.id] === undefined) {
      catalog[definition.id] = {
        workflowId: definition.id,
        name: definition.name,
        spec: null,
        availability: 'unpublished',
      };
    }
  }
  for (const version of input.versions ?? []) {
    const name = nameById.get(version.definitionId);
    catalog[`${version.definitionId}:${version.id}`] = {
      workflowId: version.definitionId,
      versionId: version.id,
      ...(name === undefined ? {} : { name }),
      spec: version.spec,
      availability: version.status === 'published' ? 'available' : 'draft',
    };
  }
  return catalog;
}

/**
 * Explicit non-active/non-draft subflow versions referenced by a workflow spec.
 * The definitions list already embeds activeVersion and draft specs, so only
 * pinned historical versions need a cached `getWorkflowVersion` request.
 */
export function collectWorkflowSubflowVersionRequests(
  spec: WorkflowSpec | null | undefined,
  definitions: readonly WorkflowDefinition[],
): WorkflowSubflowVersionRequest[] {
  const byId = new Map(definitions.map((definition) => [definition.id, definition] as const));
  const seen = new Set<string>();
  const requests: WorkflowSubflowVersionRequest[] = [];
  for (const ref of collectWorkflowSubflowRefs(spec)) {
    if (ref.versionId === undefined) {
      continue;
    }
    const definition = byId.get(ref.workflowId);
    if (
      definition?.activeVersion?.id === ref.versionId ||
      definition?.draft?.id === ref.versionId
    ) {
      continue;
    }
    const key = `${ref.workflowId}:${ref.versionId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    requests.push({ workflowId: ref.workflowId, versionId: ref.versionId });
  }
  return requests;
}
