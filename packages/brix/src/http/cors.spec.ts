import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { Brix } from '../brix';
import { ServerBindingSchema } from '../config/server-binding';
import { Injectable } from '../di/injectable';
import type { DynamicModule } from '../di/module';
import { Logger } from '../logging/logger';
import { Controller } from './controller';
import {
  createCorsMiddleware,
  createCorsOriginMatcher,
  isLoopbackHost,
  normalizeOrigin,
  parseCorsOriginsList,
  parseCorsRequestOrigin,
  resolveCorsConfig,
} from './cors';
import { Get } from './routes';

describe('CORS origin helpers', () => {
  test('isLoopbackHost matches loopback addresses and rejects wildcard/remote hosts', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('[::1]')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('LOCALHOST')).toBe(true);
    expect(isLoopbackHost('::ffff:127.0.0.1')).toBe(true);

    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLoopbackHost('::')).toBe(false);
    expect(isLoopbackHost('192.168.1.10')).toBe(false);
    expect(isLoopbackHost('')).toBe(false);
    expect(isLoopbackHost(undefined)).toBe(false);
  });

  test('normalizeOrigin normalizes valid URLs and rejects invalid/wildcard/opaque values', () => {
    expect(normalizeOrigin('https://APP.Example.com:443/subpath/')).toBe('https://app.example.com');
    expect(normalizeOrigin('http://example.com:8080/foo?bar=1')).toBe('http://example.com:8080');
    expect(normalizeOrigin('tauri://localhost')).toBe('tauri://localhost');
    expect(normalizeOrigin('TAURI://LOCALHOST/')).toBe('tauri://localhost');

    expect(normalizeOrigin('')).toBeNull();
    expect(normalizeOrigin('   ')).toBeNull();
    expect(normalizeOrigin('*')).toBeNull();
    expect(normalizeOrigin('null')).toBeNull();
    expect(normalizeOrigin('javascript:alert(1)')).toBeNull();
    expect(normalizeOrigin('https://user:pass@example.com')).toBeNull();
    expect(normalizeOrigin('not-a-url')).toBeNull();
  });

  test('parseCorsRequestOrigin rejects paths, trailing slashes, queries, hashes, and userinfo', () => {
    expect(parseCorsRequestOrigin('https://app.example.com')).toBe('https://app.example.com');
    expect(parseCorsRequestOrigin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(parseCorsRequestOrigin('tauri://localhost')).toBe('tauri://localhost');
    expect(parseCorsRequestOrigin('http://tauri.localhost')).toBe('http://tauri.localhost');
    expect(parseCorsRequestOrigin('https://tauri.localhost')).toBe('https://tauri.localhost');

    expect(parseCorsRequestOrigin('https://app.example.com/')).toBeNull();
    expect(parseCorsRequestOrigin('https://app.example.com/path')).toBeNull();
    expect(parseCorsRequestOrigin('https://app.example.com?a=1')).toBeNull();
    expect(parseCorsRequestOrigin('https://app.example.com#frag')).toBeNull();
    expect(parseCorsRequestOrigin('https://user:pass@app.example.com')).toBeNull();
    expect(parseCorsRequestOrigin('null')).toBeNull();
    expect(parseCorsRequestOrigin('*')).toBeNull();
    expect(parseCorsRequestOrigin(null)).toBeNull();
  });

  test('parseCorsOriginsList splits CSV, normalizes, deduplicates, and ignores invalid entries', () => {
    expect(
      parseCorsOriginsList(
        ' https://a.example.com/path , *, null, https://A.EXAMPLE.COM, http://b.example.com:8080 ',
      ),
    ).toEqual(['https://a.example.com', 'http://b.example.com:8080']);
  });
});

describe('createCorsOriginMatcher', () => {
  test('production on 0.0.0.0 allows only explicit origins', () => {
    const binding = ServerBindingSchema.parse({
      host: '0.0.0.0',
      port: 47474,
      cors: { allowedOrigins: ['https://app.example.com', 'https://admin.example.com'] },
    });
    const matcher = createCorsOriginMatcher(
      resolveCorsConfig({ binding, environment: 'production' }),
    );

    expect(matcher('https://app.example.com')).toBe('https://app.example.com');
    expect(matcher('https://admin.example.com')).toBe('https://admin.example.com');

    expect(matcher('https://evil.example.com')).toBeUndefined();
    expect(matcher('http://localhost:5173')).toBeUndefined();
    expect(matcher('http://127.0.0.1:47474')).toBeUndefined();
    expect(matcher('tauri://localhost')).toBeUndefined();
    expect(matcher('http://tauri.localhost')).toBeUndefined();
    expect(matcher('https://tauri.localhost')).toBeUndefined();
    expect(matcher('null')).toBeUndefined();
  });

  test('production on loopback allows Tauri origins but still blocks local dev and unknown origins', () => {
    const binding = ServerBindingSchema.parse({ host: '127.0.0.1', port: 47474 });
    const matcher = createCorsOriginMatcher(
      resolveCorsConfig({ binding, environment: 'production' }),
    );

    expect(matcher('tauri://localhost')).toBe('tauri://localhost');
    expect(matcher('http://tauri.localhost')).toBe('http://tauri.localhost');
    expect(matcher('https://tauri.localhost')).toBe('https://tauri.localhost');

    expect(matcher('http://localhost:5173')).toBeUndefined();
    expect(matcher('http://127.0.0.1:5173')).toBeUndefined();
    expect(matcher('https://evil.com')).toBeUndefined();
  });

  test('non-production allows http://localhost:* and http://127.0.0.1:* without matching spoofed hosts', () => {
    const binding = ServerBindingSchema.parse({ host: '0.0.0.0', port: 47474 });
    const matcher = createCorsOriginMatcher(resolveCorsConfig({ binding, environment: 'local' }));

    expect(matcher('http://localhost:5173')).toBe('http://localhost:5173');
    expect(matcher('http://localhost')).toBe('http://localhost');
    expect(matcher('http://127.0.0.1:47474')).toBe('http://127.0.0.1:47474');

    expect(matcher('http://localhost.evil.com')).toBeUndefined();
    expect(matcher('http://preview-abc.localhost:47474')).toBeUndefined();
    expect(matcher('https://localhost:5173')).toBeUndefined();
    expect(matcher('tauri://localhost')).toBeUndefined();
    expect(matcher('https://evil.com')).toBeUndefined();
  });
});

describe('createCorsMiddleware', () => {
  test('omits Access-Control-Allow-Origin and Access-Control-Allow-Credentials for disallowed origins', async () => {
    const binding = ServerBindingSchema.parse({
      host: '0.0.0.0',
      port: 47474,
      cors: { allowedOrigins: ['https://app.example.com'] },
    });
    const app = new Hono();
    app.use('*', createCorsMiddleware(resolveCorsConfig({ binding, environment: 'production' })));
    app.get('/ping', (c) => c.json({ ok: true }));

    const allowed = await app.fetch(
      new Request('http://localhost/ping', { headers: { Origin: 'https://app.example.com' } }),
    );
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');

    const denied = await app.fetch(
      new Request('http://localhost/ping', { headers: { Origin: 'https://evil.com' } }),
    );
    expect(denied.status).toBe(200);
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    expect(denied.headers.get('access-control-allow-credentials')).toBeNull();

    const deniedPreflight = await app.fetch(
      new Request('http://localhost/ping', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil.com',
          'Access-Control-Request-Method': 'POST',
        },
      }),
    );
    expect(deniedPreflight.status).toBe(204);
    expect(deniedPreflight.headers.get('access-control-allow-origin')).toBeNull();
    expect(deniedPreflight.headers.get('access-control-allow-credentials')).toBeNull();
    expect(deniedPreflight.headers.get('access-control-allow-methods')).toBeNull();

    const allowedPreflight = await app.fetch(
      new Request('http://localhost/ping', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://app.example.com',
          'Access-Control-Request-Method': 'POST',
        },
      }),
    );
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get('access-control-allow-origin')).toBe(
      'https://app.example.com',
    );
    expect(allowedPreflight.headers.get('access-control-allow-credentials')).toBe('true');
  });
});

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

@Controller('health')
class CorsHealthController {
  @Get()
  check(): object {
    return { status: 'ok' };
  }
}

function corsRootModule(): DynamicModule {
  return {
    module: class CorsRootModule {},
    controllers: [CorsHealthController],
    providers: [{ provide: Logger, useClass: SilentLogger }],
  };
}

describe('Brix.create CORS allowlist', () => {
  test('production server reflects only allowlisted origins and omits CORS headers otherwise', async () => {
    const app = Brix.create(corsRootModule(), {
      config: {
        preloadedConfig: {
          environment: 'production',
          server: {
            host: '0.0.0.0',
            port: 47474,
            api: { prefix: 'api' },
            cors: { allowedOrigins: ['https://app.example.com'] },
          },
        },
      },
    });
    const handler = app.getHandler();

    const allowed = await handler(
      new Request('http://localhost/api/health', {
        headers: { Origin: 'https://app.example.com' },
      }),
    );
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');

    for (const origin of [
      'https://evil.example.com',
      'http://localhost:5173',
      'tauri://localhost',
      'null',
    ]) {
      const res = await handler(
        new Request('http://localhost/api/health', { headers: { Origin: origin } }),
      );
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    }
  });

  test('loopback production server allows Tauri origins but rejects unknown and dev origins', async () => {
    const app = Brix.create(corsRootModule(), {
      config: {
        preloadedConfig: {
          environment: 'production',
          server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api' } },
        },
      },
    });
    const handler = app.getHandler();

    for (const origin of [
      'tauri://localhost',
      'http://tauri.localhost',
      'https://tauri.localhost',
    ]) {
      const res = await handler(
        new Request('http://localhost/api/health', { headers: { Origin: origin } }),
      );
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      expect(res.headers.get('access-control-allow-credentials')).toBe('true');
    }

    const devRes = await handler(
      new Request('http://localhost/api/health', { headers: { Origin: 'http://localhost:5173' } }),
    );
    expect(devRes.headers.get('access-control-allow-origin')).toBeNull();
    expect(devRes.headers.get('access-control-allow-credentials')).toBeNull();
  });

  test('non-production server allows local dev origins and blocks external origins', async () => {
    const app = Brix.create(corsRootModule(), {
      config: {
        preloadedConfig: {
          environment: 'local',
          server: { host: '0.0.0.0', port: 47474, api: { prefix: 'api' } },
        },
      },
    });
    const handler = app.getHandler();

    const devRes = await handler(
      new Request('http://localhost/api/health', { headers: { Origin: 'http://localhost:5173' } }),
    );
    expect(devRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(devRes.headers.get('access-control-allow-credentials')).toBe('true');

    const evilRes = await handler(
      new Request('http://localhost/api/health', { headers: { Origin: 'https://evil.com' } }),
    );
    expect(evilRes.headers.get('access-control-allow-origin')).toBeNull();
    expect(evilRes.headers.get('access-control-allow-credentials')).toBeNull();
  });
});
