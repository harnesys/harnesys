import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { Logger } from '../logging/logger';
import { MetricsRegistry } from '../metrics/metrics';
import { type BrixEnv, setRequestContextActor } from './context';
import { observabilityMiddleware, requestContextMiddleware, traceMiddleware } from './middleware';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Captured {
  level: string;
  fields: Record<string, unknown>;
  msg: string;
}

class RecordingLogger extends Logger {
  constructor(readonly calls: Captured[] = []) {
    super();
  }

  child(): Logger {
    return this;
  }

  info(obj: object, msg: string): void {
    this.calls.push({ level: 'info', fields: obj as Record<string, unknown>, msg });
  }

  debug(obj: object, msg: string): void {
    this.calls.push({ level: 'debug', fields: obj as Record<string, unknown>, msg });
  }

  warn(obj: object, msg: string): void {
    this.calls.push({ level: 'warn', fields: obj as Record<string, unknown>, msg });
  }

  error(obj: object, msg: string): void {
    this.calls.push({ level: 'error', fields: obj as Record<string, unknown>, msg });
  }
}

describe('HTTP observability & trace middleware', () => {
  test('includes userId and orgId in RequestLogEntry when set in request context', async () => {
    const logger = new RecordingLogger();
    const metrics = new MetricsRegistry();
    const app = new Hono<BrixEnv>();
    app.use('*', requestContextMiddleware());
    app.use('*', traceMiddleware());
    app.use('*', observabilityMiddleware(logger, metrics));
    app.get('/api/items', (c) => {
      setRequestContextActor({ userId: 'u-1', orgId: 'o-1' });
      return c.json({ ok: true });
    });

    const res = await app.fetch(
      new Request('http://localhost/api/items', {
        headers: { 'x-request-id': 'req-42' },
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('x-request-id')).toBe('req-42');
    expect(logger.calls).toHaveLength(1);
    expect(logger.calls[0]?.fields).toMatchObject({
      method: 'GET',
      path: '/api/items',
      statusCode: 200,
      traceId: 'req-42',
      userId: 'u-1',
      orgId: 'o-1',
    });
  });

  test('omits userId and orgId when no actor is bound and sanitizes invalid x-request-id', async () => {
    const logger = new RecordingLogger();
    const metrics = new MetricsRegistry();
    const app = new Hono<BrixEnv>();
    app.use('*', requestContextMiddleware());
    app.use('*', traceMiddleware());
    app.use('*', observabilityMiddleware(logger, metrics));
    app.get('/health', (c) => c.json({ ok: true }));

    const res = await app.fetch(
      new Request('http://localhost/health', {
        headers: { 'x-request-id': 'bad id with spaces' },
      }),
    );

    const traceId = res.headers.get('x-request-id');
    expect(traceId).toMatch(UUID_RE);
    expect(logger.calls).toHaveLength(1);
    expect(logger.calls[0]?.fields.traceId).toBe(traceId);
    expect('userId' in (logger.calls[0]?.fields ?? {})).toBe(false);
    expect('orgId' in (logger.calls[0]?.fields ?? {})).toBe(false);
  });
});
