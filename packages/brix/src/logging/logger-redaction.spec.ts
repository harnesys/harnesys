import { describe, expect, test } from 'bun:test';
import {
  createRequestContext,
  runWithRequestContext,
  setRequestContextActor,
  TRACE_ID_KEY,
} from '../http/context';
import { createRootLogger, type LogSink } from './logger';

describe('createRootLogger redaction and request correlation mixin', () => {
  test('redacts sensitive top-level and nested fields with [REDACTED]', () => {
    const chunks: string[] = [];
    const sink: LogSink = {
      write(chunk: string): void {
        chunks.push(chunk);
      },
    };
    const root = createRootLogger({ level: 'info', pretty: false }, undefined, sink);

    const errWithHeaders = Object.assign(new Error('upstream failed'), {
      config: {
        headers: {
          Authorization: 'Bearer err-secret',
          'x-api-key': 'err-key',
        },
      },
    });

    root.logger.info(
      {
        authorization: 'Bearer top',
        cookie: 'sid=abc',
        'set-cookie': 'sid=def; HttpOnly',
        password: 'pw',
        passwordHash: 'hash',
        temporaryPassword: 'tmp',
        token: 'tok',
        accessToken: 'acc',
        refreshToken: 'ref',
        apiKey: 'key',
        secret: 'sec',
        privateKey: 'pk',
        'x-refresh-token': 'rt',
        'x-harnesys-ticket': 'tk',
        'x-harnesys-pair-token': 'pt',
        req: {
          headers: {
            authorization: 'Bearer nested',
            cookie: 'sid=nested',
            'x-refresh-token': 'rt-nested',
            'x-harnesys-ticket': 'tk-nested',
          },
        },
        err: errWithHeaders,
        safeField: 'visible',
      },
      'redaction check',
    );

    expect(chunks).toHaveLength(1);
    const parsed = JSON.parse(chunks[0] ?? '{}') as Record<string, unknown>;
    for (const key of [
      'authorization',
      'cookie',
      'set-cookie',
      'password',
      'passwordHash',
      'temporaryPassword',
      'token',
      'accessToken',
      'refreshToken',
      'apiKey',
      'secret',
      'privateKey',
      'x-refresh-token',
      'x-harnesys-ticket',
      'x-harnesys-pair-token',
    ]) {
      expect(parsed[key]).toBe('[REDACTED]');
    }
    const req = parsed.req as { headers: Record<string, unknown> };
    expect(req.headers.authorization).toBe('[REDACTED]');
    expect(req.headers.cookie).toBe('[REDACTED]');
    expect(req.headers['x-refresh-token']).toBe('[REDACTED]');
    expect(req.headers['x-harnesys-ticket']).toBe('[REDACTED]');
    const err = parsed.err as { config: { headers: Record<string, unknown> } };
    expect(err.config.headers.Authorization).toBe('[REDACTED]');
    expect(err.config.headers['x-api-key']).toBe('[REDACTED]');
    expect(parsed.safeField).toBe('visible');
  });

  test('mixin automatically attaches traceId, userId and orgId inside a request context', () => {
    const chunks: string[] = [];
    const sink: LogSink = {
      write(chunk: string): void {
        chunks.push(chunk);
      },
    };
    const root = createRootLogger({ level: 'info', pretty: false }, undefined, sink);
    const child = root.logger.child({ context: 'OrdersService' });

    root.logger.info({ step: 'outside' }, 'outside request');

    const vars: Record<string, unknown> = { [TRACE_ID_KEY]: 'trace-99' };
    const ctx = createRequestContext(new Request('http://localhost/api/orders'), {
      get: (key) => vars[key],
      set: (key, value) => {
        vars[key] = value;
      },
    });
    runWithRequestContext(ctx, () => {
      setRequestContextActor({ userId: 'user-7', orgId: 'org-3' });
      child.info({ step: 'inside' }, 'inside request');
    });

    expect(chunks).toHaveLength(2);
    const outside = JSON.parse(chunks[0] ?? '{}') as Record<string, unknown>;
    expect('traceId' in outside).toBe(false);
    expect('userId' in outside).toBe(false);
    expect('orgId' in outside).toBe(false);

    const inside = JSON.parse(chunks[1] ?? '{}') as Record<string, unknown>;
    expect(inside).toMatchObject({
      context: 'OrdersService',
      traceId: 'trace-99',
      userId: 'user-7',
      orgId: 'org-3',
      step: 'inside',
      msg: 'inside request',
    });
  });
});
