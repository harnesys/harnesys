import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { Brix } from './brix';
import { Injectable } from './di/injectable';
import type { DynamicModule } from './di/module';
import { Controller } from './http/controller';
import { Get } from './http/routes';
import { Logger } from './logging/logger';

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
class HealthController {
  @Get()
  check(): object {
    return { status: 'ok' };
  }
}

function rootModule(): DynamicModule {
  return {
    module: class ObservabilityRootModule {},
    controllers: [HealthController],
    providers: [{ provide: Logger, useClass: SilentLogger }],
  };
}

function serverConfig(environment: string): Record<string, unknown> {
  return {
    environment,
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api' } },
  };
}

describe('production observability endpoint gating', () => {
  test('disables /openapi.json and requires bearer token for /metrics in production', async () => {
    const app = Brix.create(rootModule(), {
      config: { preloadedConfig: serverConfig('production') },
      metrics: { bearerToken: 'secret-metrics-token' },
    });
    const handler = app.getHandler();

    const openApiRes = await handler(new Request('http://localhost/openapi.json'));
    expect(openApiRes.status).toBe(404);

    const noAuthMetrics = await handler(new Request('http://localhost/metrics'));
    expect(noAuthMetrics.status).toBe(401);
    expect(noAuthMetrics.headers.get('www-authenticate')).toBe('Bearer');

    const wrongAuthMetrics = await handler(
      new Request('http://localhost/metrics', {
        headers: { authorization: 'Bearer wrong-token' },
      }),
    );
    expect(wrongAuthMetrics.status).toBe(401);

    const okMetrics = await handler(
      new Request('http://localhost/metrics', {
        headers: { authorization: 'Bearer secret-metrics-token' },
      }),
    );
    expect(okMetrics.status).toBe(200);
    expect(await okMetrics.text()).toContain('http_request_duration_seconds');
  });

  test('blocks /metrics in production when no bearer token is configured', async () => {
    const previous = process.env.HARNESYS_METRICS_TOKEN;
    delete process.env.HARNESYS_METRICS_TOKEN;
    try {
      const app = Brix.create(rootModule(), {
        config: { preloadedConfig: serverConfig('production') },
      });
      const res = await app.getHandler()(
        new Request('http://localhost/metrics', {
          headers: { authorization: 'Bearer anything' },
        }),
      );
      expect(res.status).toBe(401);
    } finally {
      if (previous !== undefined) {
        process.env.HARNESYS_METRICS_TOKEN = previous;
      }
    }
  });

  test('keeps /openapi.json and /metrics open in non-production environments', async () => {
    const app = Brix.create(rootModule(), {
      config: { preloadedConfig: serverConfig('local') },
    });
    const handler = app.getHandler();
    expect((await handler(new Request('http://localhost/openapi.json'))).status).toBe(200);
    expect((await handler(new Request('http://localhost/metrics'))).status).toBe(200);
  });
});
