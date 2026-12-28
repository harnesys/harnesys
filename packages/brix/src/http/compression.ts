import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import type { MiddlewareHandler } from 'hono';

const brotliAsync = promisify(brotliCompress);

const MIN_COMPRESS_BYTES = 1024;
const BROTLI_QUALITY = 4;

const COMPRESSIBLE_CONTENT_TYPES = new Set([
  'application/json',
  'text/plain',
  'text/html',
  'text/css',
  'application/javascript',
  'text/javascript',
  'application/xml',
  'image/svg+xml',
]);

export type CompressionEncoding = 'br' | 'gzip';

export interface BrixCompressionOptions {
  enabled?: boolean;
}

export interface CompressResponseContext {
  method: string;
  acceptEncoding: string | null | undefined;
}

function parseQuality(params: string[]): number {
  for (const param of params) {
    const [key, value] = param.split('=');
    if (key?.trim().toLowerCase() === 'q') {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
  }
  return 1;
}

export function pickCompressionEncoding(
  acceptEncoding: string | null | undefined,
): CompressionEncoding | null {
  if (!acceptEncoding) {
    return null;
  }
  const quality = new Map<string, number>();
  for (const part of acceptEncoding.split(',')) {
    const [rawName, ...params] = part.trim().split(';');
    const name = rawName?.trim().toLowerCase() ?? '';
    if (name === '') {
      continue;
    }
    quality.set(name, parseQuality(params));
  }
  const wildcard = quality.get('*') ?? 0;
  const brQ = quality.has('br') ? (quality.get('br') ?? 0) : wildcard;
  const gzipQ = quality.has('gzip') ? (quality.get('gzip') ?? 0) : wildcard;
  if (brQ === 0 && gzipQ === 0) {
    return null;
  }
  if (brQ > gzipQ) {
    return 'br';
  }
  if (gzipQ > brQ) {
    return 'gzip';
  }
  return quality.has('br') ? 'br' : 'gzip';
}

export function isCompressibleContentType(contentType: string | null): boolean {
  if (contentType === null) {
    return false;
  }
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  if (mediaType === '' || mediaType === 'text/event-stream') {
    return false;
  }
  return COMPRESSIBLE_CONTENT_TYPES.has(mediaType);
}

export function appendVaryHeader(headers: Headers, token: string): void {
  const existing = headers.get('vary');
  if (existing === null || existing.trim() === '') {
    headers.set('vary', token);
    return;
  }
  const tokens = existing
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const lower = token.toLowerCase();
  if (tokens.some((entry) => entry.toLowerCase() === lower)) {
    return;
  }
  headers.set('vary', [...tokens, token].join(', '));
}

function isNonCompressibleStatus(status: number): boolean {
  return status < 200 || status === 204 || status === 206 || status === 304;
}

function isAttachmentDisposition(contentDisposition: string | null): boolean {
  return contentDisposition?.toLowerCase().includes('attachment') === true;
}

function hasExistingEncoding(headers: Headers): boolean {
  const existing = headers.get('content-encoding');
  return existing !== null && existing.trim() !== '';
}

function isDeclaredBelowThreshold(headers: Headers): boolean {
  const rawLength = headers.get('content-length');
  if (rawLength === null) {
    return false;
  }
  const parsed = Number(rawLength);
  return Number.isFinite(parsed) && parsed < MIN_COMPRESS_BYTES;
}

function canCompressResponse(response: Response, method: string): boolean {
  if (method.toUpperCase() === 'HEAD') {
    return false;
  }
  if (response.body === null || isNonCompressibleStatus(response.status)) {
    return false;
  }
  if (hasExistingEncoding(response.headers)) {
    return false;
  }
  if (isAttachmentDisposition(response.headers.get('content-disposition'))) {
    return false;
  }
  if (!isCompressibleContentType(response.headers.get('content-type'))) {
    return false;
  }
  return !isDeclaredBelowThreshold(response.headers);
}

async function encodeBytes(
  raw: Uint8Array<ArrayBuffer>,
  encoding: CompressionEncoding,
): Promise<Uint8Array<ArrayBuffer>> {
  if (encoding === 'br') {
    const encoded = await brotliAsync(raw, {
      params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY },
    });
    return new Uint8Array(encoded);
  }
  return Bun.gzipSync(raw);
}

export async function compressResponse(
  response: Response,
  context: CompressResponseContext,
): Promise<Response> {
  const encoding = pickCompressionEncoding(context.acceptEncoding);
  if (encoding === null || !canCompressResponse(response, context.method)) {
    return response;
  }
  const raw = new Uint8Array(await response.arrayBuffer());
  if (raw.byteLength < MIN_COMPRESS_BYTES) {
    return new Response(raw, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers),
    });
  }
  const compressed = await encodeBytes(raw, encoding);
  if (compressed.byteLength >= raw.byteLength) {
    return new Response(raw, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers),
    });
  }
  const headers = new Headers(response.headers);
  headers.set('content-encoding', encoding);
  headers.set('content-length', String(compressed.byteLength));
  appendVaryHeader(headers, 'Accept-Encoding');
  return new Response(compressed, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function createCompressionMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const acceptEncoding = c.req.header('accept-encoding');
    await next();
    const compressed = await compressResponse(c.res, {
      method: c.req.method,
      acceptEncoding,
    });
    if (compressed === c.res) {
      return;
    }
    const contentEncoding = compressed.headers.get('content-encoding');
    const contentLength = compressed.headers.get('content-length');
    const vary = compressed.headers.get('vary');
    c.res = compressed;
    if (contentEncoding !== null) {
      c.header('Content-Encoding', contentEncoding);
    }
    if (contentLength !== null) {
      c.header('Content-Length', contentLength);
    }
    if (vary !== null) {
      c.header('Vary', vary);
    }
  };
}
