import type { MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import type { ServerBinding } from '../config/server-binding';

export const TAURI_ORIGINS = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
]);

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost', '::ffff:127.0.0.1']);
const LOCAL_DEV_HOSTS = new Set(['localhost', '127.0.0.1']);
const DEFAULT_CORS_MAX_AGE = 600;

export interface BrixCorsOptions {
  allowedOrigins?: readonly string[];
  allowTauriOrigins?: boolean;
  allowLocalDevOrigins?: boolean;
  isOriginAllowed?: (origin: string) => boolean;
  maxAge?: number;
}

export interface ResolvedCorsConfig {
  readonly allowedOrigins: ReadonlySet<string>;
  readonly allowTauriOrigins: boolean;
  readonly allowLocalDevOrigins: boolean;
  readonly isOriginAllowed?: (origin: string) => boolean;
  readonly maxAge: number;
}

export function isLoopbackHost(host: string | undefined): boolean {
  if (typeof host !== 'string') {
    return false;
  }
  const normalized = host
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, '$1');
  return LOOPBACK_HOSTS.has(normalized);
}

/**
 * Normalizes a configured URL or origin (e.g. PUBLIC_URL or HARNESYS_CORS_ORIGINS entry)
 * into a canonical origin string. Returns null for empty, wildcard, opaque, or invalid values.
 */
export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '*' || trimmed.toLowerCase() === 'null') {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'tauri://localhost' || lower === 'tauri://localhost/') {
    return 'tauri://localhost';
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  if (parsed.origin === 'null') {
    return null;
  }
  return parsed.origin;
}

/**
 * Strictly parses an incoming HTTP Origin header.
 * Unlike normalizeOrigin, rejects origins carrying paths, trailing slashes, queries, hashes, or userinfo.
 */
export function parseCorsRequestOrigin(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '*' || trimmed.toLowerCase() === 'null') {
    return null;
  }
  if (trimmed.toLowerCase() === 'tauri://localhost') {
    return 'tauri://localhost';
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
    return null;
  }
  if (trimmed.endsWith('/') || parsed.origin === 'null') {
    return null;
  }
  return parsed.origin;
}

export function parseCorsOriginsList(raw: string | readonly string[] | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  const items = typeof raw === 'string' ? raw.split(',') : raw;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const normalized = normalizeOrigin(item);
    if (normalized !== null && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

export function isLocalDevOrigin(normalizedOrigin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(normalizedOrigin);
  } catch {
    return false;
  }
  return parsed.protocol === 'http:' && LOCAL_DEV_HOSTS.has(parsed.hostname);
}

export function resolveCorsConfig(args: {
  binding: ServerBinding;
  environment?: string;
  options?: BrixCorsOptions;
}): ResolvedCorsConfig {
  const fromBinding = parseCorsOriginsList(args.binding.cors?.allowedOrigins);
  const fromOptions = parseCorsOriginsList(args.options?.allowedOrigins);
  const allowedOrigins = new Set<string>([...fromBinding, ...fromOptions]);
  const env = args.environment?.trim().toLowerCase();
  const allowTauriOrigins =
    args.options?.allowTauriOrigins ??
    args.binding.cors?.allowTauriOrigins ??
    isLoopbackHost(args.binding.host);
  const allowLocalDevOrigins =
    args.options?.allowLocalDevOrigins ??
    args.binding.cors?.allowLocalDevOrigins ??
    env !== 'production';
  const maxAge = args.options?.maxAge ?? args.binding.cors?.maxAge ?? DEFAULT_CORS_MAX_AGE;

  return {
    allowedOrigins,
    allowTauriOrigins,
    allowLocalDevOrigins,
    isOriginAllowed: args.options?.isOriginAllowed,
    maxAge,
  };
}

export function createCorsOriginMatcher(
  config: ResolvedCorsConfig,
): (rawOrigin: string) => string | undefined {
  return (rawOrigin: string): string | undefined => {
    const normalized = parseCorsRequestOrigin(rawOrigin);
    if (normalized === null) {
      return undefined;
    }
    if (config.allowedOrigins.has(normalized)) {
      return rawOrigin.trim();
    }
    if (config.allowTauriOrigins && TAURI_ORIGINS.has(normalized)) {
      return rawOrigin.trim();
    }
    if (config.allowLocalDevOrigins && isLocalDevOrigin(normalized)) {
      return rawOrigin.trim();
    }
    if (config.isOriginAllowed?.(normalized) === true) {
      return rawOrigin.trim();
    }
    return undefined;
  };
}

export function createCorsMiddleware(config: ResolvedCorsConfig): MiddlewareHandler {
  const matcher = createCorsOriginMatcher(config);
  const allowedCors = cors({
    origin: (origin) => matcher(origin),
    credentials: true,
    maxAge: config.maxAge,
  });
  return async (c, next) => {
    const rawOrigin = c.req.header('origin');
    if (rawOrigin !== undefined && matcher(rawOrigin) !== undefined) {
      return await allowedCors(c, next);
    }
    if (c.req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { Vary: 'Origin' } });
    }
    await next();
    c.header('Vary', 'Origin', { append: true });
  };
}
