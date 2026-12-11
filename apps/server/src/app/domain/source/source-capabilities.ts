import type { SourceCapabilities, SourceDistribution, SourceVcs } from '@harnesys/contracts';
import type { RepositoryWorktreeState } from './repository-worktree.ts';
import type { SourceCapability } from './source.error.ts';

export interface SourceCapabilityContext {
  localHostId: string;
  vcs: SourceVcs | null;
  primaryWorktreeState?: RepositoryWorktreeState | null;
}

const NO_CAPABILITIES: SourceCapabilities = {
  files: false,
  watch: false,
  git: false,
  lsp: false,
  knowledge: false,
  agentRuns: false,
  terminal: false,
};

const LOCAL_HOST_CAPABILITIES: SourceCapabilities = {
  files: true,
  watch: true,
  git: true,
  lsp: true,
  knowledge: true,
  agentRuns: true,
  terminal: true,
};

const REMOTE_HOST_CAPABILITIES: SourceCapabilities = {
  files: true,
  watch: false,
  git: false,
  lsp: false,
  knowledge: false,
  agentRuns: true,
  terminal: false,
};

const ADDON_CLOUD_CAPABILITIES: SourceCapabilities = {
  files: true,
  watch: true,
  git: true,
  lsp: true,
  knowledge: true,
  agentRuns: true,
  terminal: true,
};

const SSH_CAPABILITIES: SourceCapabilities = {
  files: true,
  watch: false,
  git: false,
  lsp: false,
  knowledge: false,
  agentRuns: false,
  terminal: true,
};

function localHostCapabilities(context: SourceCapabilityContext): SourceCapabilities {
  const ready =
    context.primaryWorktreeState === undefined || context.primaryWorktreeState === 'ready';
  return {
    ...LOCAL_HOST_CAPABILITIES,
    git: context.vcs !== null && ready,
  };
}

export function sourceCapabilities(
  distribution: SourceDistribution,
  context: SourceCapabilityContext,
): SourceCapabilities {
  switch (distribution.kind) {
    case 'host-bound':
      return distribution.hostId === context.localHostId
        ? localHostCapabilities(context)
        : REMOTE_HOST_CAPABILITIES;
    case 'addon-cloud':
      return ADDON_CLOUD_CAPABILITIES;
    case 'ssh':
      return SSH_CAPABILITIES;
    default:
      return NO_CAPABILITIES;
  }
}

export function sourceCapabilityRemedy(
  distribution: SourceDistribution,
  capability: SourceCapability,
  sshHostName: string | null,
): string {
  if (distribution.kind === 'ssh') {
    return sshHostName
      ? `This source lives on SSH host ${sshHostName}. Make the host a fleet node to enable it.`
      : 'This source lives on an SSH host. Make the host a fleet node to enable it.';
  }
  return `This source does not support ${capability}.`;
}
