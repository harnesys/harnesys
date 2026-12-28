import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { brotliDecompressSync } from 'node:zlib';
import { Hono } from 'hono';
import { Brix } from '../brix';
import { Injectable } from '../di/injectable';
import type { DynamicModule } from '../di/module';
import { Logger } from '../logging/logger';
import {
  appendVaryHeader,
  createCompressionMiddleware,
  isCompressibleContentType,
  pickCompressionEncoding,
} from './compression';
import { Controller } from './controller';
import { Get } from './routes';

@Injectable()
class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

function largePayload(): { items: Array<{ id: number; text: string }> } {
  return {
    items: Array.from({ length: 40 }, (_, id) => ({
      id,
      text: `compressible-payload-entry-${id}-repeating-content`,
    })),
  };
}

describe('compression helpers', () => {
  test('pickCompressionEncoding respects q-values and preference order', () => {
    expect(pickCompressionEncoding('gzip, deflate, br')).toBe('br');
    expect(pickCompressionEncoding('br')).toBe('br');
    expect(pickCompressionEncoding('gzip')).toBe('gzip');
    expect(pickCompressionEncoding('*')).toBe('gzip');
    expect(pickCompressionEncoding('gzip;q=1.0, br;q=0.5')).toBe('gzip');
    expect(pickCompressionEncoding('gzip;q=0.4, br;q=0.9')).toBe('br');
    expect(pickCompressionEncoding('br;q=0, gzip;q=1')).toBe('gzip');
    expect(pickCompressionEncoding('br;q=0, *')).toBe('gzip');
    expect(pickCompressionEncoding('identity')).toBeNull();
    expect(pickCompressionEncoding('br;q=0, gzip;q=0')).toBeNull();
    expect(pickCompressionEncoding(null)).toBeNull();
    expect(pickCompressionEncoding('')).toBeNull();
  });

  test('isCompressibleContentType accepts compressible media types and rejects SSE', () => {
    expect(isCompressibleContentType('application/json; charset=utf-8')).toBe(true);
    expect(isCompressibleContentType('text/plain')).toBe(true);
    expect(isCompressibleContentType('text/html; charset=utf-8')).toBe(true);
    expect(isCompressibleContentType('text/css')).toBe(true);
    expect(isCompressibleContentType('application/javascript')).toBe(true);
    expect(isCompressibleContentType('application/xml')).toBe(true);
    expect(isCompressibleContentType('image/svg+xml')).toBe(true);
    expect(isCompressibleContentType('text/event-stream')).toBe(false);
    expect(isCompressibleContentType('text/event-stream; charset=utf-8')).toBe(false);
    expect(isCompressibleContentType('application/octet-stream')).toBe(false);
    expect(isCompressibleContentType(null)).toBe(false);
  });

  test('appendVaryHeader preserves existing tokens without duplicates', () => {
    const headers = new Headers();
    appendVaryHeader(headers, 'Accept-Encoding');
    expect(headers.get('vary')).toBe('Accept-Encoding');

    appendVaryHeader(headers, 'accept-encoding');
    expect(headers.get('vary')).toBe('Accept-Encoding');

    const withOrigin = new Headers({ Vary: 'Origin' });
    appendVaryHeader(withOrigin, 'Accept-Encoding');
    expect(withOrigin.get('vary')).toBe('Origin, Accept-Encoding');
  });
});

describe('createCompressionMiddleware', () => {
  test('compresses >=1KB JSON with brotli and sets headers cleanly', async () => {
    const app = new Hono();
    app.use('*', createCompressionMiddleware());
    const payload = largePayload();
    app.get('/data', (c) => {
      c.header('Vary', 'Origin');
      return c.json(payload);
    });

    const res = await app.fetch(
      new Request('http://localhost/data', {
        headers: { 'Accept-Encoding': 'gzip, deflate, br' },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('br');
    expect(res.headers.get('vary')).toBe('Origin, Accept-Encoding');
    const rawCompressed = new Uint8Array(await res.arrayBuffer());
    expect(res.headers.get('content-length')).toBe(String(rawCompressed.byteLength));
    const decoded = JSON.parse(brotliDecompressSync(rawCompressed).toString('utf8'));
    expect(decoded).toEqual(payload);
  });

  test('compresses >=1KB JSON with gzip when client only accepts gzip', async () => {
    const app = new Hono();
    app.use('*', createCompressionMiddleware());
    const payload = largePayload();
    app.get('/data', (c) => c.json(payload));

    const res = await app.fetch(
      new Request('http://localhost/data', {
        headers: { 'Accept-Encoding': 'gzip' },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('vary')).toBe('Accept-Encoding');
    const rawCompressed = new Uint8Array(await res.arrayBuffer());
    expect(res.headers.get('content-length')).toBe(String(rawCompressed.byteLength));
    const decoded = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(rawCompressed)));
    expect(decoded).toEqual(payload);
  });

  test('leaves <1KB JSON uncompressed', async () => {
    const app = new Hono();
    app.use('*', createCompressionMiddleware());
    app.get('/small', (c) => c.json({ ok: true }));

    const res = await app.fetch(
      new Request('http://localhost/small', {
        headers: { 'Accept-Encoding': 'br, gzip' },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(await res.json()).toEqual({ ok: true });
  });

  test('never buffers or compresses text/event-stream SSE responses', async () => {
    const app = new Hono();
    app.use('*', createCompressionMiddleware());
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const encoder = new TextEncoder();
    const firstChunk = `data: ${'a'.repeat(1500)}\n\n`;
    const secondChunk = 'data: done\n\n';

    app.get('/events', () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
          controller.enqueue(encoder.encode(firstChunk));
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
      });
    });

    const res = await app.fetch(
      new Request('http://localhost/events', {
        headers: { 'Accept-Encoding': 'br, gzip' },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBeNull();
    const reader = res.body?.getReader();
    expect(reader).toBeDefined();
    if (!reader) {
      return;
    }
    const readFirst = await reader.read();
    expect(readFirst.done).toBe(false);
    expect(new TextDecoder().decode(readFirst.value)).toBe(firstChunk);

    streamController?.enqueue(encoder.encode(secondChunk));
    streamController?.close();
    const readSecond = await reader.read();
    expect(new TextDecoder().decode(readSecond.value)).toBe(secondChunk);
    const end = await reader.read();
    expect(end.done).toBe(true);
  });

  test('skips attachment downloads, existing Content-Encoding, HEAD, and 204', async () => {
    const app = new Hono();
    app.use('*', createCompressionMiddleware());
    const text = 'x'.repeat(2048);
    const preEncoded = Bun.gzipSync(new TextEncoder().encode(text));

    app.get('/download', () => {
      return new Response(text, {
        headers: {
          'content-type': 'application/json',
          'content-disposition': 'attachment; filename="export.json"',
        },
      });
    });
    app.get('/pre-encoded', () => {
      return new Response(preEncoded, {
        headers: {
          'content-type': 'application/json',
          'content-encoding': 'gzip',
        },
      });
    });
    app.get('/empty', () => new Response(null, { status: 204 }));
    app.all('/head-target', (c) => {
      if (c.req.method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: { 'content-type': 'application/json', 'content-length': '2048' },
        });
      }
      return new Response(text, { headers: { 'content-type': 'application/json' } });
    });

    const dl = await app.fetch(
      new Request('http://localhost/download', { headers: { 'Accept-Encoding': 'br, gzip' } }),
    );
    expect(dl.headers.get('content-encoding')).toBeNull();
    expect(await dl.text()).toBe(text);

    const pre = await app.fetch(
      new Request('http://localhost/pre-encoded', { headers: { 'Accept-Encoding': 'br' } }),
    );
    expect(pre.headers.get('content-encoding')).toBe('gzip');
    expect(new Uint8Array(await pre.arrayBuffer())).toEqual(preEncoded);

    const empty = await app.fetch(
      new Request('http://localhost/empty', { headers: { 'Accept-Encoding': 'br, gzip' } }),
    );
    expect(empty.status).toBe(204);
    expect(empty.headers.get('content-encoding')).toBeNull();

    const head = await app.fetch(
      new Request('http://localhost/head-target', {
        method: 'HEAD',
        headers: { 'Accept-Encoding': 'br, gzip' },
      }),
    );
    expect(head.status).toBe(200);
    expect(head.headers.get('content-encoding')).toBeNull();
  });
});

describe('Brix.create compression integration', () => {
  @Controller('items')
  class ItemsController {
    @Get()
    list(): object {
      return largePayload();
    }
  }

  function makeModule(): DynamicModule {
    return {
      module: class CompressionTestModule {},
      controllers: [ItemsController],
      providers: [{ provide: Logger, useClass: SilentLogger }],
    };
  }

  const baseConfig = {
    preloadedConfig: { server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api' } } },
  };

  test('enables compression by default and respects compression.enabled=false', async () => {
    const enabledApp = Brix.create(makeModule(), { config: baseConfig });
    const compressed = await enabledApp.getHandler()(
      new Request('http://localhost/api/items', { headers: { 'Accept-Encoding': 'gzip' } }),
    );
    expect(compressed.headers.get('content-encoding')).toBe('gzip');
    expect(compressed.headers.get('vary')).toContain('Accept-Encoding');

    const disabledApp = Brix.create(makeModule(), {
      config: baseConfig,
      compression: { enabled: false },
    });
    const raw = await disabledApp.getHandler()(
      new Request('http://localhost/api/items', { headers: { 'Accept-Encoding': 'gzip' } }),
    );
    expect(raw.headers.get('content-encoding')).toBeNull();
    expect(await raw.json()).toEqual(largePayload());
  });
});
