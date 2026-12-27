import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LspRuntimeSettings, LspServerRole, PluginDiagnostic } from '@harnesys/contracts';
import {
  DEFAULT_LSP_RUNTIME_SETTINGS,
  dedupDiagnostics,
  isRecord,
  type LspServerSpec,
  parseLspServerEntry,
  parseLspServers,
  parseRuntimeSettings,
} from './org-lsp-parse.ts';

export {
  DEFAULT_LSP_RUNTIME_SETTINGS,
  type LspServerSpec,
  parseExtensionMap,
  parseLspServers,
} from './org-lsp-parse.ts';

export interface OrgLspFile {
  raw: unknown;
  servers: LspServerSpec[];
  runtime: LspRuntimeSettings;
  diagnostics: PluginDiagnostic[];
}

export function readLspJsonText(text: string, pathLabel: string): OrgLspFile {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return {
      raw: {},
      servers: [],
      runtime: { ...DEFAULT_LSP_RUNTIME_SETTINGS },
      diagnostics: [],
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed) as unknown;
  } catch (error) {
    return {
      raw: {},
      servers: [],
      runtime: { ...DEFAULT_LSP_RUNTIME_SETTINGS },
      diagnostics: [
        {
          level: 'error',
          code: 'server_config_invalid',
          message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
          path: pathLabel,
        },
      ],
    };
  }
  const record = isRecord(raw) ? (raw.servers ?? raw) : raw;
  const parsed = parseLspServers(record, pathLabel);
  const runtime = parseRuntimeSettings(raw, pathLabel);
  const servers = parsed.servers.filter((spec) => !isFileDisabled(record, spec.serverId));
  return {
    raw,
    servers,
    runtime: runtime.runtime,
    diagnostics: dedupDiagnostics([...parsed.diagnostics, ...runtime.diagnostics]),
  };
}

export function withSourceLspOverride(
  orgFile: OrgLspFile,
  sourceLspJson: string | null | undefined,
  sourcePathLabel: string,
): OrgLspFile {
  if (!sourceLspJson) {
    return orgFile;
  }
  const sourceFile = readLspJsonText(sourceLspJson, sourcePathLabel);
  if (sourceFile.servers.length === 0) {
    return orgFile;
  }
  const overridden = new Set(sourceFile.servers.map((server) => server.serverId));
  return {
    ...orgFile,
    servers: [
      ...sourceFile.servers,
      ...orgFile.servers.filter((server) => !overridden.has(server.serverId)),
    ],
  };
}

export function readOrgLspFile(path: string): OrgLspFile {
  if (!existsSync(path)) {
    return {
      raw: {},
      servers: [],
      runtime: { ...DEFAULT_LSP_RUNTIME_SETTINGS },
      diagnostics: [],
    };
  }
  return readLspJsonText(readFileSync(path, 'utf8'), path);
}

export function writeOrgLspFile(path: string, raw: unknown): void {
  const record = isRecord(raw) ? (raw.servers ?? raw) : raw;
  const parsed = parseLspServers(record, path);
  const runtime = parseRuntimeSettings(raw, path);
  const diagnostics = dedupDiagnostics([...parsed.diagnostics, ...runtime.diagnostics]);
  if (diagnostics.length > 0) {
    const details = diagnostics
      .map((diagnostic) => `${diagnostic.path ?? path}: ${diagnostic.message}`)
      .join('; ');
    throw new Error(`invalid LSP config: ${details}`);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
}

export function isFileDisabled(raw: unknown, serverId: string): boolean {
  const record = containerOf(raw);
  if (!record) {
    return false;
  }
  const entry = record[serverId];
  return isRecord(entry) && entry.disabled === true;
}

export function disabledFileEntries(raw: unknown): LspServerSpec[] {
  const record = containerOf(raw);
  if (!record) {
    return [];
  }
  const servers: LspServerSpec[] = [];
  for (const [serverId, value] of Object.entries(record)) {
    if (serverId === 'runtime') {
      continue;
    }
    if (!isRecord(value) || value.disabled !== true) {
      continue;
    }
    const parsed = parseLspServerEntry(serverId, value, '');
    if ('spec' in parsed) {
      servers.push(parsed.spec);
    }
  }
  return servers;
}

export function withFileDisabled(
  raw: unknown,
  serverId: string,
  fallback: {
    command: string;
    args?: string[];
    role?: LspServerRole;
    extensionToLanguage: Record<string, string>;
  },
  disabled: boolean,
): unknown {
  const next = { ...fallback, disabled };
  if (isRecord(raw) && isRecord(raw.servers)) {
    const servers = { ...(raw.servers as Record<string, unknown>) };
    const existing = servers[serverId];
    return {
      ...raw,
      servers: {
        ...servers,
        [serverId]: { ...(isRecord(existing) ? existing : next), disabled },
      },
    };
  }
  if (isRecord(raw)) {
    const existing = raw[serverId];
    return { ...raw, [serverId]: { ...(isRecord(existing) ? existing : next), disabled } };
  }
  return { [serverId]: next };
}

export function withServerUpsert(
  raw: unknown,
  serverId: string,
  spec: {
    command: string;
    args?: string[];
    role?: LspServerRole;
    extensionToLanguage?: Record<string, string>;
  },
): unknown {
  const existing = existingServerEntry(raw, serverId);
  const entry: Record<string, unknown> = {
    ...(existing ?? {}),
    command: spec.command,
  };
  if (spec.args !== undefined) {
    entry.args = spec.args;
  }
  if (spec.role !== undefined) {
    entry.role = spec.role;
  }
  if (spec.extensionToLanguage !== undefined) {
    entry.extensionToLanguage = spec.extensionToLanguage;
  } else if (!isRecord(entry.extensionToLanguage)) {
    entry.extensionToLanguage = {};
  }
  if (isRecord(raw) && isRecord(raw.servers)) {
    const servers = { ...(raw.servers as Record<string, unknown>) };
    servers[serverId] = entry;
    return { ...raw, servers };
  }
  if (isRecord(raw)) {
    return { ...raw, [serverId]: entry };
  }
  return { [serverId]: entry };
}

function existingServerEntry(raw: unknown, serverId: string): Record<string, unknown> | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const container = isRecord(raw.servers) ? raw.servers : raw;
  const entry = container[serverId];
  return isRecord(entry) ? entry : undefined;
}

export function withRuntimeSettings(raw: unknown, settings: LspRuntimeSettings): unknown {
  if (!isRecord(raw)) {
    return { servers: {}, runtime: settings };
  }
  if (isRecord(raw.servers)) {
    const { runtime: _previousRuntime, ...rest } = raw;
    return { ...rest, servers: raw.servers, runtime: settings };
  }
  const { runtime: _previousRuntime, ...servers } = raw;
  return { servers, runtime: settings };
}

export function withoutServer(raw: unknown, serverId: string): unknown {
  if (isRecord(raw) && isRecord(raw.servers)) {
    const servers = { ...(raw.servers as Record<string, unknown>) };
    delete servers[serverId];
    return { ...raw, servers };
  }
  if (isRecord(raw)) {
    const next = { ...raw };
    delete next[serverId];
    return next;
  }
  return raw;
}

export function fileHasServer(file: OrgLspFile, serverId: string): boolean {
  if (serverId === 'runtime') {
    return false;
  }
  if (file.servers.some((server) => server.serverId === serverId)) {
    return true;
  }
  const record = containerOf(file.raw);
  if (record === undefined) {
    return false;
  }
  const entry = record[serverId];
  return isRecord(entry);
}

function containerOf(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const inner = raw.servers;
  if (inner !== undefined) {
    return isRecord(inner) ? inner : undefined;
  }
  return raw;
}
