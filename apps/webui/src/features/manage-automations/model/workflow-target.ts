import type { WorkflowVersion } from '@harnesys/contracts';

export type WorkflowVersionAvailability = 'active' | 'published' | 'pending' | 'unavailable';

export function workflowVersionAvailability(
  versions: readonly Pick<WorkflowVersion, 'id' | 'status'>[],
  versionId: string,
  loaded: boolean,
): WorkflowVersionAvailability {
  if (versionId === '') {
    return 'active';
  }
  if (!loaded) {
    return 'pending';
  }
  return versions.some((version) => version.id === versionId && version.status === 'published')
    ? 'published'
    : 'unavailable';
}
