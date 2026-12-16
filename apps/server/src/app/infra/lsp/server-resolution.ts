import type { LspServerSpec } from 'harnesys';
import type { LspServerSpec as FileLspSpec } from '../../domain/lsp/org-lsp-file.ts';
import type { PluginLspEntry } from '../../domain/plugin/plugin-runtime.port.ts';

export type ResolvedLspSpec = LspServerSpec | FileLspSpec;

export interface ResolvedLspServer {
  serverId: string;
  spec: ResolvedLspSpec;
  origin: 'file' | 'plugin';
  shadowed: boolean;
}

export function resolveLspServers(
  fileServers: readonly FileLspSpec[],
  pluginServers: readonly PluginLspEntry[],
  disabledKeys: ReadonlySet<string>,
): ResolvedLspServer[] {
  const candidates: ResolvedLspServer[] = [
    ...fileServers.map((spec) => ({
      serverId: `file:${spec.serverId}`,
      spec,
      origin: 'file' as const,
      shadowed: false,
    })),
    ...pluginServers
      .filter((entry) => !entry.disabled && !disabledKeys.has(entry.serverId))
      .map((entry) => ({
        serverId: entry.serverId,
        spec: entry.spec,
        origin: 'plugin' as const,
        shadowed: false,
      })),
  ];
  const owner = new Map<string, ResolvedLspServer>();
  for (const candidate of candidates) {
    if (roleOf(candidate) !== 'intelligence') {
      continue;
    }
    for (const ext of Object.keys(candidate.spec.extensionToLanguage)) {
      if (!owner.has(ext)) {
        owner.set(ext, candidate);
      }
    }
  }
  const active: ResolvedLspServer[] = [];
  for (const candidate of candidates) {
    if (roleOf(candidate) === 'lint') {
      candidate.shadowed = false;
      active.push(candidate);
      continue;
    }
    if (!ownsAnyExtension(candidate, owner)) {
      continue;
    }
    candidate.shadowed = losesAnyExtension(candidate, owner);
    active.push(candidate);
  }
  return active;
}

function roleOf(candidate: ResolvedLspServer): 'intelligence' | 'lint' {
  return candidate.spec.role ?? 'intelligence';
}

function ownsAnyExtension(
  candidate: ResolvedLspServer,
  owner: Map<string, ResolvedLspServer>,
): boolean {
  for (const ext of Object.keys(candidate.spec.extensionToLanguage)) {
    if (owner.get(ext) === candidate) {
      return true;
    }
  }
  return false;
}

function losesAnyExtension(
  candidate: ResolvedLspServer,
  owner: Map<string, ResolvedLspServer>,
): boolean {
  for (const ext of Object.keys(candidate.spec.extensionToLanguage)) {
    if (owner.get(ext) !== candidate) {
      return true;
    }
  }
  return false;
}

export function extensionOwnerMap(
  resolved: readonly ResolvedLspServer[],
): Map<string, ResolvedLspServer> {
  const map = new Map<string, ResolvedLspServer>();
  for (const candidate of resolved) {
    if (roleOf(candidate) !== 'intelligence') {
      continue;
    }
    for (const ext of Object.keys(candidate.spec.extensionToLanguage)) {
      if (!map.has(ext)) {
        map.set(ext, candidate);
      }
    }
  }
  return map;
}

export function extensionServersMap(
  resolved: readonly ResolvedLspServer[],
): Map<string, ResolvedLspServer[]> {
  const owners = extensionOwnerMap(resolved);
  const extensions = new Set<string>();
  for (const candidate of resolved) {
    for (const ext of Object.keys(candidate.spec.extensionToLanguage)) {
      extensions.add(ext);
    }
  }
  const map = new Map<string, ResolvedLspServer[]>();
  for (const ext of extensions) {
    const servers: ResolvedLspServer[] = [];
    const seen = new Set<string>();
    const push = (candidate: ResolvedLspServer | undefined): void => {
      if (candidate === undefined || seen.has(candidate.serverId)) {
        return;
      }
      seen.add(candidate.serverId);
      servers.push(candidate);
    };
    push(owners.get(ext));
    for (const candidate of resolved) {
      if (roleOf(candidate) === 'lint' && Object.hasOwn(candidate.spec.extensionToLanguage, ext)) {
        push(candidate);
      }
    }
    if (servers.length > 0) {
      map.set(ext, servers);
    }
  }
  return map;
}
