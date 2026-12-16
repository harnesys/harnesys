import type { LspRuntimeSettings, LspServerRole, PluginDiagnostic } from '@harnesys/contracts';
import { LspRuntimeSettingsSchema } from '@harnesys/contracts';
import { catalogSpecById } from './lsp-catalog.ts';

export const DEFAULT_LSP_RUNTIME_SETTINGS: LspRuntimeSettings = {
  idleTimeoutMinutes: 10,
  maxSessions: 8,
};

export interface LspServerSpec {
  serverId: string;
  command: string;
  args?: string[];
  role?: LspServerRole;
  extensionToLanguage: Record<string, string>;
  settings?: unknown;
  initializationOptions?: unknown;
  env?: Record<string, string>;
}

export function parseLspServers(
  record: unknown,
  pathLabel: string,
): {
  servers: LspServerSpec[];
  diagnostics: PluginDiagnostic[];
} {
  const diagnostics: PluginDiagnostic[] = [];
  const servers: LspServerSpec[] = [];
  if (record === undefined || record === null) {
    return { servers, diagnostics };
  }
  if (!isRecord(record)) {
    diagnostics.push(invalidDiag(pathLabel, 'LSP servers must be an object'));
    return { servers, diagnostics };
  }
  for (const [serverId, value] of Object.entries(record)) {
    if (serverId === 'runtime') {
      continue;
    }
    const parsed = parseLspServerEntry(serverId, value, pathLabel);
    if ('diagnostic' in parsed) {
      diagnostics.push(parsed.diagnostic);
      continue;
    }
    servers.push(parsed.spec);
  }
  return { servers, diagnostics };
}

export function parseExtensionMap(value: unknown): Record<string, string> {
  const extensionToLanguage: Record<string, string> = {};
  if (!isRecord(value)) {
    return extensionToLanguage;
  }
  for (const [ext, languageId] of Object.entries(value)) {
    if (typeof languageId === 'string' && languageId.trim().length > 0) {
      const key = ext.startsWith('.') ? ext : `.${ext}`;
      extensionToLanguage[key] = languageId.trim();
    }
  }
  return extensionToLanguage;
}

export function parseRuntimeSettings(
  raw: unknown,
  pathLabel: string,
): { runtime: LspRuntimeSettings; diagnostics: PluginDiagnostic[] } {
  const candidate = isRecord(raw) ? raw.runtime : undefined;
  if (candidate === undefined) {
    return { runtime: { ...DEFAULT_LSP_RUNTIME_SETTINGS }, diagnostics: [] };
  }
  const parsed = LspRuntimeSettingsSchema.safeParse(candidate);
  if (parsed.success) {
    return { runtime: parsed.data, diagnostics: [] };
  }
  const message = parsed.error.issues[0]?.message ?? 'invalid value';
  return {
    runtime: { ...DEFAULT_LSP_RUNTIME_SETTINGS },
    diagnostics: [invalidDiag(pathLabel, `invalid runtime settings: ${message}`)],
  };
}

export function parseLspServerEntry(
  serverId: string,
  value: unknown,
  pathLabel: string,
): { spec: LspServerSpec } | { diagnostic: PluginDiagnostic } {
  if (!isRecord(value)) {
    return { diagnostic: invalidDiag(pathLabel, `server "${serverId}" must be an object`) };
  }
  const command = typeof value.command === 'string' ? value.command.trim() : '';
  if (command.length === 0) {
    return { diagnostic: invalidDiag(pathLabel, `server "${serverId}" requires command`) };
  }
  const extensionToLanguage = parseExtensionMap(value.extensionToLanguage);
  const spec: LspServerSpec = { serverId, command, extensionToLanguage };
  if (Array.isArray(value.args)) {
    spec.args = value.args.filter((item): item is string => typeof item === 'string');
  }
  if (value.role === undefined) {
    spec.role = catalogSpecById(serverId)?.role ?? 'intelligence';
  } else if (value.role === 'intelligence' || value.role === 'lint') {
    spec.role = value.role;
  } else {
    return { diagnostic: invalidDiag(pathLabel, `server "${serverId}" has invalid role`) };
  }
  if (value.settings !== undefined) {
    spec.settings = value.settings;
  }
  if (value.initializationOptions !== undefined) {
    spec.initializationOptions = value.initializationOptions;
  }
  const env = parseEnv(value.env);
  if (env !== undefined) {
    spec.env = env;
  }
  return { spec };
}

function parseEnv(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const env: Record<string, string> = {};
  for (const [key, envValue] of Object.entries(value)) {
    if (typeof envValue === 'string') {
      env[key] = envValue;
    }
  }
  return Object.keys(env).length > 0 ? env : undefined;
}

export function dedupDiagnostics(diagnostics: PluginDiagnostic[]): PluginDiagnostic[] {
  const seen = new Set<string>();
  return diagnostics.filter((diagnostic) => {
    const key = `${diagnostic.level}|${diagnostic.code}|${diagnostic.path ?? ''}|${diagnostic.message}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function invalidDiag(pathLabel: string, message: string): PluginDiagnostic {
  return {
    level: 'error',
    code: 'server_config_invalid',
    message,
    ...(pathLabel ? { path: pathLabel } : {}),
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
