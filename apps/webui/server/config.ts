import { join } from 'node:path';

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

function resolvePreviewDomain(publicUrl: string): string {
  const hostname = publicUrl === '' ? undefined : hostnameOf(publicUrl);
  return hostname === undefined ? 'preview.localhost' : `preview.${hostname}`;
}

export function loadConfig(): WebConfig {
  const apiPort = Number(firstEnv('SERVER_PORT') ?? 47474);
  const publicUrl = trimmedEnv('PUBLIC_URL') ?? '';
  return {
    port: Number(firstEnv('HARNESYS_WEB_PORT', 'WEB_PORT') ?? 8080),
    staticDir: firstEnv('HARNESYS_WEB_STATIC', 'STATIC_DIR') ?? join(import.meta.dir, '..', 'dist'),
    upstreamOrigin: firstEnv('HARNESYS_UPSTREAM', 'UPSTREAM') ?? `http://127.0.0.1:${apiPort}`,
    previewDomain: resolvePreviewDomain(publicUrl),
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
