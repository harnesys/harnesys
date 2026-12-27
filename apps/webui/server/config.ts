import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { normalizePreviewSubdomainPrefix } from '@harnesys/contracts';

export interface WebConfig {
  port: number;
  staticDir: string;
  upstreamOrigin: string;
  previewDomain: string;
}

function firstEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key];
    if (value !== undefined && value !== '') {
      return value;
    }
  }
  return undefined;
}

function trimmedEnv(key: string): string | undefined {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
}

function hostnameOf(url: string): string | undefined {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return hostname === '' ? undefined : hostname;
  } catch {
    return undefined;
  }
}

function resolvePreviewDomain(publicUrl: string, prefix: string): string {
  const hostname = publicUrl === '' ? undefined : hostnameOf(publicUrl);
  const base = hostname ?? 'localhost';
  return prefix ? `${prefix}.${base}` : base;
}

function defaultStaticDir(): string {
  const sourceDir = join(import.meta.dir, '..', 'dist');
  if (!Bun.main.includes('$bunfs')) {
    return sourceDir;
  }
  const execDir = dirname(process.execPath);
  const installed = join(execDir, 'web', 'dist');
  if (existsSync(installed)) {
    return installed;
  }
  const legacy = join(execDir, 'dist');
  return existsSync(legacy) ? legacy : installed;
}

export function loadConfig(): WebConfig {
  const apiPort = Number(firstEnv('SERVER_PORT') ?? 47474);
  const publicUrl = trimmedEnv('PUBLIC_URL') ?? '';
  const previewPrefix = normalizePreviewSubdomainPrefix(process.env.PREVIEW_SUBDOMAIN_PREFIX);
  return {
    port: Number(firstEnv('HARNESYS_WEB_PORT', 'WEB_PORT') ?? 8080),
    staticDir: firstEnv('HARNESYS_WEB_STATIC', 'STATIC_DIR') ?? defaultStaticDir(),
    upstreamOrigin: firstEnv('HARNESYS_UPSTREAM', 'UPSTREAM') ?? `http://127.0.0.1:${apiPort}`,
    previewDomain: resolvePreviewDomain(publicUrl, previewPrefix),
  };
}

function hostWithoutPort(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (value === '') {
    return '';
  }
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? value : value.slice(0, end + 1);
  }
  const colon = value.indexOf(':');
  return colon === -1 ? value : value.slice(0, colon);
}

export function isPreviewHost(
  host: string | null | undefined,
  config: Pick<WebConfig, 'previewDomain'>,
): boolean {
  if (!host) {
    return false;
  }
  const suffix = `.${config.previewDomain}`;
  return host.split(',').some((entry) => {
    const name = hostWithoutPort(entry);
    if (!name.endsWith(suffix)) {
      return false;
    }
    const label = name.slice(0, -suffix.length);
    return label.length > 0 && !label.includes('.');
  });
}
