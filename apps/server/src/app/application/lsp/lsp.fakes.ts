import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolchainDiscovery, ToolchainRuntimeVersion } from '@harnesys/contracts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import type {
  ToolchainResolution,
  ToolchainRuntimeUpdate,
} from '../../domain/toolchain/toolchain.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';

export const emptyPluginRuntime = Object.assign(Object.create(PluginRuntimePort.prototype), {
  bundle: async () => ({
    entries: [],
    skills: {},
    mcpJson: {},
    agents: [],
    lspServers: [],
  }),
  invalidate: () => undefined,
}) as PluginRuntimePort;

export const emptyPluginRegistry = Object.assign(Object.create(PluginRegistryPort.prototype), {
  approvals: () => [],
  listDisabledServers: () => [],
  setServerDisabled: () => undefined,
}) as PluginRegistryPort;

export class RecordingLsp extends LspPort {
  invalidatedOrgs: string[] = [];
  invalidatedServers: [string, string][] = [];

  override invalidateOrg(orgId: string): void {
    this.invalidatedOrgs.push(orgId);
  }

  override invalidateServer(orgId: string, serverId: string): void {
    this.invalidatedServers.push([orgId, serverId]);
  }

  override syncDocument(): Promise<never> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override diagnostics(): Promise<never> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override definition(): Promise<never> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override references(): Promise<never> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override hover(): Promise<never> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override completion(): Promise<never> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override resolveCompletion(): Promise<never> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override onDiagnostics(): () => void {
    return () => undefined;
  }
}

export class MissingToolchain extends ToolchainPort {
  override resolve(_orgId: string): ToolchainResolution {
    return { pathEnv: '', dirs: [] };
  }

  override hasBinary(_orgId: string, _command: string): boolean {
    return false;
  }

  override overrides(_orgId: string): Record<string, string> {
    return {};
  }

  override invalidate(_orgId: string): void {}

  override installRuntime(): Promise<ToolchainRuntimeVersion> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override reinstallRuntime(): Promise<ToolchainRuntimeVersion> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override updateRuntime(): Promise<ToolchainRuntimeUpdate> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override removeRuntime(): Promise<void> {
    return Promise.reject(new Error('not used in this spec'));
  }

  override discover(_orgId: string, _commands: readonly string[]): Promise<ToolchainDiscovery> {
    return Promise.resolve({
      shells: [],
      runtimes: [],
      activeRuntimes: { node: null, python: null, rust: null, go: null },
      installers: { node: 'bundled', python: null, rust: null, go: 'bundled' },
      effectiveDirs: [],
      commands: [],
      mode: 'auto',
    });
  }
}

export function createLayout(home: string): HostFsLayoutPort {
  const layout: Pick<HostFsLayoutPort, 'ensureOrgDir' | 'lspConfigPath' | 'identityDbPath'> = {
    ensureOrgDir: (orgId) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
    lspConfigPath: (orgId) => join(home, 'orgs', orgId, 'lsp.json'),
    identityDbPath: () => join(home, 'identity.db'),
  };
  return layout as HostFsLayoutPort;
}
