import { extname } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.css',
  '.html',
  '.js',
  '.json',
  '.map',
  '.svg',
  '.txt',
  '.webmanifest',
]);

const MIN_SIZE_BYTES = 1024;
const MAX_CACHE_BYTES = 48 * 1024 * 1024;

export type ContentEncoding = 'br' | 'gzip';

export type StaticCompressor = (
  raw: Uint8Array<ArrayBuffer>,
  encoding: ContentEncoding,
) => Promise<Uint8Array<ArrayBuffer>>;

export interface StaticCompressionCacheOptions {
  maxCacheBytes?: number;
  compress?: StaticCompressor;
}

export interface StaticCompressionCache {
  compressFile(
    path: string,
    mtimeMs: number,
    encoding: ContentEncoding,
  ): Promise<Uint8Array<ArrayBuffer> | null>;
}

export function isCompressible(target: string, size: number): boolean {
  return size >= MIN_SIZE_BYTES && COMPRESSIBLE_EXTENSIONS.has(extname(target).toLowerCase());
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

export function pickEncoding(acceptEncoding: string | null): ContentEncoding | null {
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

interface CacheEntry {
  contentEncoding: ContentEncoding;
  bytes: Uint8Array<ArrayBuffer>;
  size: number;
}

function cacheKey(path: string, mtimeMs: number, encoding: ContentEncoding): string {
  return `${path}\u0000${mtimeMs}\u0000${encoding}`;
}

async function defaultCompress(
  raw: Uint8Array<ArrayBuffer>,
  encoding: ContentEncoding,
): Promise<Uint8Array<ArrayBuffer>> {
  if (encoding === 'br') {
    return new Uint8Array(
      await brotliAsync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
    );
  }
  return new Uint8Array(await gzipAsync(raw, { level: 6 }));
}

export function createStaticCompressionCache(
  options?: StaticCompressionCacheOptions,
): StaticCompressionCache {
  const maxCacheBytes = options?.maxCacheBytes ?? MAX_CACHE_BYTES;
  const compress = options?.compress ?? defaultCompress;
  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>();
  let cacheBytes = 0;

  function remember(key: string, entry: CacheEntry): void {
    if (entry.size > maxCacheBytes) {
      return;
    }
    const existing = cache.get(key);
    if (existing !== undefined) {
      cache.delete(key);
      cacheBytes -= existing.size;
    }
    cache.set(key, entry);
    cacheBytes += entry.size;
    while (cacheBytes > maxCacheBytes) {
      const oldest = cache.keys().next();
      if (oldest.done) {
        break;
      }
      const evicted = cache.get(oldest.value);
      cache.delete(oldest.value);
      cacheBytes -= evicted?.size ?? 0;
    }
  }

  async function compressAndStore(
    key: string,
    path: string,
    encoding: ContentEncoding,
  ): Promise<Uint8Array<ArrayBuffer> | null> {
    const raw = new Uint8Array(await Bun.file(path).arrayBuffer());
    const compressed = await compress(raw, encoding);
    if (compressed.byteLength >= raw.byteLength) {
      return null;
    }
    remember(key, {
      contentEncoding: encoding,
      bytes: compressed,
      size: compressed.byteLength,
    });
    return compressed;
  }

  return {
    compressFile(
      path: string,
      mtimeMs: number,
      encoding: ContentEncoding,
    ): Promise<Uint8Array<ArrayBuffer> | null> {
      const key = cacheKey(path, mtimeMs, encoding);
      const cached = cache.get(key);
      if (cached !== undefined) {
        // Promote hit to most-recently-used position.
        cache.delete(key);
        cache.set(key, cached);
        return Promise.resolve(cached.bytes);
      }
      const pending = inFlight.get(key);
      if (pending !== undefined) {
        return pending;
      }
      const task = compressAndStore(key, path, encoding).finally(() => {
        inFlight.delete(key);
      });
      inFlight.set(key, task);
      return task;
    },
  };
}

const defaultCache = createStaticCompressionCache();

export function compressFile(
  path: string,
  mtimeMs: number,
  encoding: ContentEncoding,
): Promise<Uint8Array<ArrayBuffer> | null> {
  return defaultCache.compressFile(path, mtimeMs, encoding);
}
