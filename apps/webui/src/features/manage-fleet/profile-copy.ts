import type { ExecutionProfileListItem } from '@harnesys/contracts';

export function hostCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'host' : 'hosts'}`;
}

export function profileKindLabel(profile: ExecutionProfileListItem): string {
  return profile.system ? 'System' : 'Custom';
}

export function profileIsolationLabel(profile: ExecutionProfileListItem): string {
  return profile.isolation === 'container' ? 'container' : 'host';
}

export function profileIsolationDescription(profile: ExecutionProfileListItem): string {
  if (profile.isolation === 'container') {
    if (profile.dockerImage) {
      return `Each run gets a Docker workspace on the host using ${profile.dockerImage}.`;
    }
    return 'Each run gets a Docker workspace on the host using the built-in image.';
  }
  if (profileOsSandboxActive(profile)) {
    return 'Runs on the host inside the OS sandbox (writes stay in the workspace).';
  }
  return 'Runs execute directly on the host without container isolation between runs.';
}

export function profileOsSandboxActive(profile: ExecutionProfileListItem): boolean {
  return profile.isolation === 'host' && profile.sandboxPolicy?.mode === 'os';
}
