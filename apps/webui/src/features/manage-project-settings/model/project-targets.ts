import type { Project } from '@/entities/project';

export function distributionLabelFor(project: Project): string {
  if (project.connectionId) {
    return 'Over SSH';
  }
  if (project.driver === 'host-bound') {
    return 'On this computer';
  }
  return 'Cloud mirror';
}

export function projectHostName(
  project: Project,
  hosts: readonly { name: string; connection?: { id: string }; node?: { id: string } }[],
  selfNodeId: string | null,
): string {
  if (project.connectionId) {
    const host = hosts.find((item) => item.connection?.id === project.connectionId);
    return host?.name ?? 'Unavailable';
  }
  if (project.driver !== 'host-bound') {
    return 'This machine';
  }
  if (project.hostId && project.hostId === selfNodeId) {
    return 'This machine';
  }
  const host = hosts.find((item) => item.node?.id === project.hostId);
  return host?.name ?? 'Unavailable';
}

export function relocateTargetFor(project: Project) {
  return {
    id: project.id,
    name: project.name,
    path: project.path,
    pathKind: project.pathKind,
    distributionKind: project.driver ?? 'host-bound',
    ...(project.hostId ? { hostId: project.hostId } : {}),
    ...(project.connectionId ? { connectionId: project.connectionId } : {}),
    hasGit: project.hasGit === true,
  };
}

export function detachTargetFor(project: Project) {
  return {
    id: project.id,
    name: project.name,
    isDefault: project.isDefault === true,
    path: project.path,
    pathKind: project.pathKind,
    distributionKind: project.driver ?? 'host-bound',
    hasGit: project.hasGit === true,
    ...(project.addonId ? { addonId: project.addonId } : {}),
  };
}
