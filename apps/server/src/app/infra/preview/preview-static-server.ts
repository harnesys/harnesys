import { realpath, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { decodePreviewUrlPath, isPathWithin } from '../../domain/preview/preview-path.ts';
import type { PreviewSession } from '../../domain/preview/preview-session.ts';
import { injectPreviewBridge } from './preview-bridge-response.ts';
import { previewErrorResponse, previewNotFoundResponse } from './preview-error-page.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.pdf': 'application/pdf',
};

interface ResolvedFile {
  path: string;
  size: number;
}

interface ExistingTarget {
  path: string;
  size: number;
  isDirectory: boolean;
  isFile: boolean;
}

@Injectable()
export class PreviewStaticServer {
  async handle(request: Request, session: PreviewSession): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return previewErrorResponse(
        405,
        'Method not allowed',
        'Static previews support GET and HEAD requests only.',
        { allow: 'GET, HEAD' },
      );
    }
    if (session.kind !== 'static' || session.rootPath === null) {
      return previewNotFoundResponse();
    }
    const segments = decodePreviewUrlPath(new URL(request.url).pathname);
    if (segments === null) {
      return previewNotFoundResponse();
    }
    const rootReal = await resolveRoot(session.rootPath);
    if (!rootReal) {
      return previewNotFoundResponse();
    }
    const file = await resolveRequestFile(rootReal, segments);
    if (!file) {
      return previewNotFoundResponse();
    }
    const extension = extname(file.path).toLowerCase();
    if (extension === '.html' || extension === '.htm') {
      return await serveHtmlFile(file.path, request.method === 'HEAD');
    }
    return serveFile(file.path, file.size, request.method === 'HEAD');
  }
}

async function resolveRequestFile(
  rootReal: string,
  segments: string[],
): Promise<ResolvedFile | null> {
  const candidate = resolve(rootReal, ...segments);
  if (!isPathWithin(rootReal, candidate)) {
    return null;
  }
  const target = await resolveExisting(candidate);
  if (target) {
    return resolveExistingTarget(target, rootReal);
  }
  const last = segments.at(-1) ?? '';
  if (last !== '' && extname(last) !== '') {
    return null;
  }
  return resolveFile(join(rootReal, 'index.html'), rootReal);
}

async function resolveExistingTarget(
  target: ExistingTarget,
  rootReal: string,
): Promise<ResolvedFile | null> {
  const canonical = await canonicalPath(target.path, rootReal);
  if (!canonical) {
    return null;
  }
  if (target.isDirectory) {
    return resolveFile(join(canonical, 'index.html'), rootReal);
  }
  return target.isFile ? { path: canonical, size: target.size } : null;
}

async function resolveRoot(absoluteRoot: string): Promise<string | null> {
  try {
    const rootReal = await realpath(absoluteRoot);
    const info = await stat(rootReal);
    return info.isDirectory() ? rootReal : null;
  } catch {
    return null;
  }
}

async function resolveExisting(candidate: string): Promise<ExistingTarget | null> {
  try {
    const info = await stat(candidate);
    return {
      path: candidate,
      size: info.size,
      isDirectory: info.isDirectory(),
      isFile: info.isFile(),
    };
  } catch {
    return null;
  }
}

async function resolveFile(candidate: string, rootReal: string): Promise<ResolvedFile | null> {
  try {
    const canonical = await canonicalPath(candidate, rootReal);
    if (!canonical) {
      return null;
    }
    const info = await stat(canonical);
    return info.isFile() ? { path: canonical, size: info.size } : null;
  } catch {
    return null;
  }
}

async function canonicalPath(candidate: string, rootReal: string): Promise<string | null> {
  try {
    const canonical = await realpath(candidate);
    return isPathWithin(rootReal, canonical) ? canonical : null;
  } catch {
    return null;
  }
}

function serveFile(path: string, size: number, head: boolean): Response {
  const headers = buildFileHeaders(path, size);
  return new Response(head ? null : Bun.file(path), { status: 200, headers });
}

async function serveHtmlFile(path: string, head: boolean): Promise<Response> {
  const html = await Bun.file(path).text();
  const injected = injectPreviewBridge(html);
  const size = new TextEncoder().encode(injected).byteLength;
  const headers = buildFileHeaders(path, size);
  return new Response(head ? null : injected, { status: 200, headers });
}

function buildFileHeaders(path: string, size: number): Headers {
  return new Headers({
    'Content-Type': MIME_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(size),
  });
}
