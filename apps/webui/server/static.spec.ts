import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.ts';
import type { WebConfig } from './config.ts';
import { createStaticHandler, etagOf, WEB_CONTENT_SECURITY_POLICY } from './static.ts';
import { createStaticCompressionCache, type StaticCompressor } from './static-compression.ts';

describe('static server ETag and 304 Not Modified', () => {
  let staticDir: string;
  let config: WebConfig;

  beforeEach(() => {
    staticDir = mkdtempSync(join(tmpdir(), 'harnesys-webui-static-'));
    mkdirSync(join(staticDir, 'assets'), { recursive: true });
    writeFileSync(
      join(staticDir, 'index.html'),
      `<!doctype html><html><body>${'hello '.repeat(300)}</body></html>`,
      'utf8',
    );
    writeFileSync(
      join(staticDir, 'assets', 'app.js'),
      `export const payload = "${'chunk-data-'.repeat(250)}";\n`,
      'utf8',
    );
    writeFileSync(join(staticDir, 'tiny.txt'), 'small', 'utf8');
    config = {
      port: 8080,
      staticDir,
      upstreamOrigin: 'http://127.0.0.1:47474',
      previewDomain: 'preview.localhost',
    };
  });

  afterEach(() => {
    rmSync(staticDir, { recursive: true, force: true });
  });

  test('sets weak ETag and returns 304 Not Modified when If-None-Match matches', async () => {
    const assetPath = join(staticDir, 'assets', 'app.js');
    const stats = statSync(assetPath);
    const expectedEtag = etagOf(stats.size, stats.mtimeMs);
    expect(expectedEtag).toBe(`W/"${stats.size}-${Math.trunc(stats.mtimeMs)}"`);

    const app = createApp(config);
    const first = await app.fetch(
      new Request('http://localhost:8080/assets/app.js', {
        headers: { 'accept-encoding': 'br, gzip' },
      }),
    );
    expect(first.status).toBe(200);
    expect(first.headers.get('etag')).toBe(expectedEtag);
    expect(first.headers.get('content-encoding')).toBe('br');
    expect(first.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(first.headers.get('vary')).toBe('accept-encoding');

    const notModified = await app.fetch(
      new Request('http://localhost:8080/assets/app.js', {
        headers: {
          'accept-encoding': 'br, gzip',
          'if-none-match': expectedEtag,
        },
      }),
    );
    expect(notModified.status).toBe(304);
    expect(await notModified.text()).toBe('');
    expect(notModified.headers.get('etag')).toBe(expectedEtag);
    expect(notModified.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(notModified.headers.get('vary')).toBe('accept-encoding');
    expect(notModified.headers.get('content-security-policy')).toBe(WEB_CONTENT_SECURITY_POLICY);
    expect(notModified.headers.get('x-content-type-options')).toBe('nosniff');
    expect(notModified.headers.get('x-frame-options')).toBe('DENY');
    expect(notModified.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });

  test('supports weak comparison, ETag lists, and non-matching If-None-Match', async () => {
    const serveStatic = createStaticHandler(staticDir);
    const stats = statSync(join(staticDir, 'index.html'));
    const weakEtag = etagOf(stats.size, stats.mtimeMs);
    const strongForm = weakEtag.slice(2);

    const strongMatch = await serveStatic('/', 'gzip', strongForm);
    expect(strongMatch.status).toBe(304);
    expect(strongMatch.headers.get('cache-control')).toBe('no-cache');
    expect(strongMatch.headers.get('vary')).toBe('accept-encoding');

    const listMatch = await serveStatic('/', 'gzip', `"other", ${weakEtag}`);
    expect(listMatch.status).toBe(304);

    const mismatch = await serveStatic('/', 'gzip', 'W/"0-0"');
    expect(mismatch.status).toBe(200);
    expect(mismatch.headers.get('etag')).toBe(weakEtag);
    expect(mismatch.headers.get('content-encoding')).toBe('gzip');

    const tinyStats = statSync(join(staticDir, 'tiny.txt'));
    const tinyEtag = etagOf(tinyStats.size, tinyStats.mtimeMs);
    const tiny304 = await serveStatic('/tiny.txt', 'gzip', tinyEtag);
    expect(tiny304.status).toBe(304);
    expect(tiny304.headers.get('etag')).toBe(tinyEtag);
  });
});

describe('static compression cache LRU and deduplication', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'harnesys-webui-cache-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  test('promotes cache hits so LRU evicts the least-recently-used asset', async () => {
    const fileA = join(tempDir, 'a.js');
    const fileB = join(tempDir, 'b.js');
    const fileC = join(tempDir, 'c.js');
    const source = 'a'.repeat(2000);
    writeFileSync(fileA, source, 'utf8');
    writeFileSync(fileB, source, 'utf8');
    writeFileSync(fileC, source, 'utf8');

    const calls: string[] = [];
    let counter = 0;
    const fakeCompress: StaticCompressor = async () => {
      counter += 1;
      calls.push(`call-${counter}`);
      // Each compressed result is 100 bytes (< 2000 raw bytes).
      return new Uint8Array(100).fill(counter);
    };

    const cache = createStaticCompressionCache({
      maxCacheBytes: 220,
      compress: fakeCompress,
    });

    const mtimeA = statSync(fileA).mtimeMs;
    const mtimeB = statSync(fileB).mtimeMs;
    const mtimeC = statSync(fileC).mtimeMs;

    await cache.compressFile(fileA, mtimeA, 'gzip');
    await cache.compressFile(fileB, mtimeB, 'gzip');
    expect(calls).toHaveLength(2);

    // Access A to promote it to most-recently-used.
    const hitA = await cache.compressFile(fileA, mtimeA, 'gzip');
    expect(hitA?.byteLength).toBe(100);
    expect(calls).toHaveLength(2);

    // Insert C: cache holds 220 bytes, so B (least-recently-used) must be evicted, not A.
    await cache.compressFile(fileC, mtimeC, 'gzip');
    expect(calls).toHaveLength(3);

    // A must still be a cache hit.
    await cache.compressFile(fileA, mtimeA, 'gzip');
    expect(calls).toHaveLength(3);

    // B was evicted and must re-compress.
    await cache.compressFile(fileB, mtimeB, 'gzip');
    expect(calls).toHaveLength(4);
  });

  test('deduplicates concurrent cold compression requests for the same asset', async () => {
    const file = join(tempDir, 'bundle.js');
    writeFileSync(file, `console.log("${'repeat-'.repeat(400)}");`, 'utf8');
    const mtime = statSync(file).mtimeMs;

    let invocations = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const slowCompress: StaticCompressor = async (raw) => {
      invocations += 1;
      await gate;
      return Bun.gzipSync(raw);
    };

    const cache = createStaticCompressionCache({ compress: slowCompress });

    const pending = [
      cache.compressFile(file, mtime, 'gzip'),
      cache.compressFile(file, mtime, 'gzip'),
      cache.compressFile(file, mtime, 'gzip'),
      cache.compressFile(file, mtime, 'gzip'),
      cache.compressFile(file, mtime, 'gzip'),
    ];
    release?.();
    const results = await Promise.all(pending);

    expect(invocations).toBe(1);
    for (const result of results) {
      expect(result).toEqual(results[0]);
      expect(result).not.toBeNull();
    }
  });

  test('clears in-flight entry on compression error so subsequent calls retry', async () => {
    const file = join(tempDir, 'flaky.js');
    writeFileSync(file, `export const s = "${'flaky-'.repeat(300)}";`, 'utf8');
    const mtime = statSync(file).mtimeMs;

    let attempts = 0;
    const flakyCompress: StaticCompressor = async (raw) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('transient compression error');
      }
      return Bun.gzipSync(raw);
    };

    const cache = createStaticCompressionCache({ compress: flakyCompress });

    await expect(cache.compressFile(file, mtime, 'gzip')).rejects.toThrow(
      'transient compression error',
    );
    const retry = await cache.compressFile(file, mtime, 'gzip');
    expect(attempts).toBe(2);
    expect(retry).not.toBeNull();
  });
});
