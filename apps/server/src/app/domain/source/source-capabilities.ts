import type { SourceCapabilities, SourceDistribution } from '@harnesys/contracts';

export interface SourceCapabilityContext {
  localHostId: string;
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

export function sourceCapabilities(
  distribution: SourceDistribution,
  context: SourceCapabilityContext,
): SourceCapabilities {
  switch (distribution.kind) {
    case 'host-bound':
      return distribution.hostId === context.localHostId
        ? LOCAL_HOST_CAPABILITIES
        : REMOTE_HOST_CAPABILITIES;
    case 'addon-cloud':
      return ADDON_CLOUD_CAPABILITIES;
    case 'ssh':
      return SSH_CAPABILITIES;
    default:
      return NO_CAPABILITIES;
  }
}
