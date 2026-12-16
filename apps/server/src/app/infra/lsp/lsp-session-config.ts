import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LspServerSpec } from 'harnesys';
import { isRecord } from './lsp-messages.ts';
import { resolveTsserverJs } from './resolve-tsserver.ts';

export function sessionSettings(
  config: LspServerSpec,
  projectRoot: string,
): Record<string, unknown> {
  const base = isRecord(config.settings) ? { ...config.settings } : {};
  if (config.command !== 'vscode-eslint-language-server') {
    return base;
  }
  if (base.workspaceFolder === undefined) {
    base.workspaceFolder = {
      uri: pathToFileURL(projectRoot).href,
      name: basename(projectRoot),
    };
  }
  return base;
}

export function enrichInitializationOptions(config: LspServerSpec): unknown {
  const base = isRecord(config.initializationOptions) ? { ...config.initializationOptions } : {};
  if (config.command !== 'typescript-language-server') {
    return base;
  }
  const tsserver = isRecord(base.tsserver) ? { ...base.tsserver } : {};
  if (typeof tsserver.path === 'string' || typeof tsserver.fallbackPath === 'string') {
    base.tsserver = tsserver;
    return base;
  }
  const fallbackPath = resolveTsserverJs();
  if (fallbackPath !== undefined) {
    tsserver.fallbackPath = fallbackPath;
  }
  base.tsserver = tsserver;
  return base;
}

export function resolveWorkspaceConfiguration(settings: unknown, params: unknown): unknown[] {
  const items = isRecord(params) && Array.isArray(params.items) ? params.items : [];
  return items.map((item) => resolveConfigItem(settings, item));
}

function resolveConfigItem(settings: unknown, item: unknown): unknown {
  if (settings === undefined) {
    return null;
  }
  if (!isRecord(item) || typeof item.section !== 'string' || item.section.length === 0) {
    return settings;
  }
  let current: unknown = settings;
  for (const part of item.section.split('.')) {
    if (!isRecord(current) || !(part in current)) {
      return null;
    }
    current = current[part];
  }
  return current ?? null;
}
