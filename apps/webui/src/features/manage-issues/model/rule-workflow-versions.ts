import type { WorkflowVersion } from '@harnesys/contracts';

export const ACTIVE_WORKFLOW_VERSION = 'active';

export interface WorkflowVersionOption {
  value: string;
  label: string;
}

export interface WorkflowVersionSelection {
  options: WorkflowVersionOption[];
  missing: boolean;
}

export function workflowVersionSelection(
  versions: readonly Pick<WorkflowVersion, 'versionNumber' | 'status'>[],
  pinnedVersion: number | undefined,
  state: 'pending' | 'error' | 'ready',
): WorkflowVersionSelection {
  const published = versions.filter((version) => version.status === 'published');
  const matched =
    pinnedVersion === undefined
      ? undefined
      : published.find((version) => version.versionNumber === pinnedVersion);
  const options: WorkflowVersionOption[] = [
    { value: ACTIVE_WORKFLOW_VERSION, label: 'Active version' },
    ...published.map((version) => ({
      value: String(version.versionNumber),
      label: `v${version.versionNumber}`,
    })),
  ];
  if (pinnedVersion !== undefined && matched === undefined) {
    let suffix = ' (not published)';
    if (state === 'pending') {
      suffix = '';
    } else if (state === 'error') {
      suffix = ' (unavailable)';
    }
    options.push({
      value: String(pinnedVersion),
      label: `v${pinnedVersion}${suffix}`,
    });
  }
  return {
    options,
    missing: pinnedVersion !== undefined && state === 'ready' && matched === undefined,
  };
}
