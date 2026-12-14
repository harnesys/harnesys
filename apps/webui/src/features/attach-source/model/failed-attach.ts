import { openDetachSourceDialog } from '@/features/detach-source';
import type { BridgedProject } from '@/shared/api/projects';
import type { FailedAttach } from './use-add-source-mutation';

export function failedProject(
  projects: readonly BridgedProject[],
  failed: FailedAttach | null,
): BridgedProject | null {
  if (failed === null) {
    return null;
  }
  return (
    projects.find((project) => project.path !== null && project.path === failed.path.trim()) ?? null
  );
}

export async function detachFailedSource(
  source: BridgedProject,
  orgId: string,
): Promise<boolean | null> {
  return await openDetachSourceDialog(
    {
      id: source.id,
      name: source.name,
      isDefault: source.isDefault === true,
      path: source.path,
      pathKind: source.pathKind,
      distributionKind: source.driver ?? 'host-bound',
      hasGit: source.hasGit === true,
      ...(source.addonId ? { addonId: source.addonId } : {}),
    },
    orgId,
  );
}

export function runDetach(
  source: BridgedProject | null,
  orgId: string | null,
  onDone: () => void,
): void {
  if (!source || !orgId) {
    return;
  }
  void detachFailedSource(source, orgId).then((detached) => {
    if (detached) {
      onDone();
    }
  });
}
