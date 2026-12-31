import type { OrgSettings } from '@harnesys/contracts';
import type { McpServerInfo, PackRegistration, SkillRegistry } from 'harnesys';
import type { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import type {
  McpRuntimeError,
  PluginRuntimeBundle,
} from '../../../domain/plugin/plugin-runtime.port.ts';
import { isHostWired } from '../../../domain/runtime/org-pack-list.ts';
import type { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';

export function orgSettingsOf(
  deps: { orgSettings: OrgSettingsPort },
  orgId: string,
): OrgSettings | undefined {
  try {
    return deps.orgSettings.get(orgId);
  } catch {
    return undefined;
  }
}

export function packRegistrationsOf(
  deps: { packRegistry?: PackRegistryPort | undefined },
  hostPacks: PackRegistration[],
): PackRegistration[] {
  const addons = deps.packRegistry?.registrations().filter((r) => !isHostWired(r.pack.name)) ?? [];
  return [...hostPacks, ...addons];
}

export function mergeMcpServers(
  live: McpServerInfo[],
  startFailures: McpServerInfo[],
  skipped: Record<string, McpRuntimeError>,
): McpServerInfo[] {
  const seen = new Set(live.map((server) => server.serverId));
  const failed: McpServerInfo[] = [];
  const add = (server: McpServerInfo): void => {
    if (seen.has(server.serverId)) {
      return;
    }
    seen.add(server.serverId);
    failed.push(server);
  };
  for (const server of startFailures) {
    add(server);
  }
  for (const [serverId, failure] of Object.entries(skipped)) {
    add({
      serverId,
      transport: failure.transport,
      connected: false,
      tools: [],
      resources: [],
      error: failure.error,
    });
  }
  return [...live, ...failed];
}

export function emptyBundle(): PluginRuntimeBundle {
  return {
    entries: [],
    skills: emptySkillsRegistry(),
    mcpJson: { mcpServers: {} },
    agents: [],
    lspServers: [],
  };
}

export function emptySkillsRegistry(): SkillRegistry {
  return {
    list: () => [],
    load: () => {
      throw new Error('unknown skill');
    },
    loadFile: () => {
      throw new Error('unknown skill');
    },
    reload: () => undefined,
  };
}

export function hashString(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}
