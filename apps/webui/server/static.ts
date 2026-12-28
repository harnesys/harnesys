import { type Stats, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { compressFile, isCompressible, pickEncoding } from './static-compression.ts';

const MIME: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export const WEB_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: https:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: https: http://127.0.0.1:* http://localhost:*",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': WEB_CONTENT_SECURITY_POLICY,
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};

function notFound(): Response {
  return new Response('not found', { status: 404, headers: SECURITY_HEADERS });
}

function mimeTypeOf(path: string): string {
  return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

export type StaticHandler = (
  pathname: string,
  acceptEncoding: string | null,
  ifNoneMatch?: string | null,
) => Promise<Response>;

function cacheControlOf(target: string, root: string): string {
  const assetsDir = join(root, 'assets') + sep;
  return target.startsWith(assetsDir) ? 'public, max-age=31536000, immutable' : 'no-cache';
}

export function etagOf(size: number, mtimeMs: number): string {
  return `W/"${size}-${Math.trunc(mtimeMs)}"`;
}

function stripWeakPrefix(tag: string): string {
  return tag.startsWith('W/') ? tag.slice(2) : tag;
}

export function matchesIfNoneMatch(ifNoneMatch: string | null | undefined, etag: string): boolean {
  if (!ifNoneMatch) {
    return false;
  }
  const trimmed = ifNoneMatch.trim();
  if (trimmed === '*') {
    return true;
  }
  const target = stripWeakPrefix(etag);
  for (const part of trimmed.split(',')) {
    const candidate = part.trim();
    if (candidate !== '' && stripWeakPrefix(candidate) === target) {
      return true;
    }
  }
  return false;
}

interface ResolvedStaticTarget {
  target: string;
  stats: Stats;
}

function resolveStaticTarget(root: string, relative: string): ResolvedStaticTarget | Response {
  const candidate = normalize(join(root, relative));
  if (candidate !== root && !candidate.startsWith(root + sep)) {
    return new Response('forbidden', { status: 403, headers: SECURITY_HEADERS });
  }
  let target = candidate;
  if (statSync(target, { throwIfNoEntry: false })?.isDirectory()) {
    target = join(target, 'index.html');
  }
  let stats = statSync(target, { throwIfNoEntry: false });
  if (!stats?.isFile()) {
    if (extname(relative) !== '') {
      return notFound();
    }
    target = join(root, 'index.html');
    stats = statSync(target, { throwIfNoEntry: false });
    if (!stats?.isFile()) {
      return notFound();
    }
  }
  return { target, stats };
}

export function createStaticHandler(staticDir: string): StaticHandler {
  const root = resolve(staticDir);
  return async (pathname, acceptEncoding, ifNoneMatch) => {
    let relative: string;
    try {
      relative = decodeURIComponent(pathname);
    } catch {
      return new Response('bad request', { status: 400, headers: SECURITY_HEADERS });
    }
    const resolved = resolveStaticTarget(root, relative);
    if (resolved instanceof Response) {
      return resolved;
    }
    const { target, stats } = resolved;
    const etag = etagOf(stats.size, stats.mtimeMs);
    const compressible = isCompressible(target, stats.size);
    const cacheControl = cacheControlOf(target, root);

    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      const notModifiedHeaders: Record<string, string> = {
        ...SECURITY_HEADERS,
        'cache-control': cacheControl,
        etag,
        ...(compressible ? { vary: 'accept-encoding' } : {}),
      };
      return new Response(null, { status: 304, headers: notModifiedHeaders });
    }

    const headers: Record<string, string> = {
      ...SECURITY_HEADERS,
      'content-type': mimeTypeOf(target),
      'cache-control': cacheControl,
      etag,
    };
    if (!compressible) {
      return new Response(Bun.file(target), { headers });
    }
    const encoding = pickEncoding(acceptEncoding);
    const compressed = encoding ? await compressFile(target, stats.mtimeMs, encoding) : null;
    if (!encoding || !compressed) {
      return new Response(Bun.file(target), { headers: { ...headers, vary: 'accept-encoding' } });
    }
    return new Response(compressed, {
      headers: { ...headers, 'content-encoding': encoding, vary: 'accept-encoding' },
    });
  };
}
