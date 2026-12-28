import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { Container } from '../di/container';
import type { ErrorResponse } from '../errors/error-filter';
import { Controller } from './controller';
import { buildHono, DEFAULT_MAX_REQUEST_BODY_BYTES, DuplicateRouteException } from './hono-adapter';
import { Body } from './params';
import { BodyLimit, Delete, Get, Post } from './routes';

describe('readBody empty and malformed body handling', () => {
  const OptionalSchema = z.object({ deleteFiles: z.boolean().optional() }).optional();
  const RequiredSchema = z.object({ name: z.string().min(1) });

  @Controller('items')
  class ItemsController {
    @Delete(':id')
    remove(@Body(OptionalSchema) body: z.infer<typeof OptionalSchema>): object {
      return { received: body ?? null };
    }

    @Post()
    create(@Body(RequiredSchema) body: z.infer<typeof RequiredSchema>): object {
      return { name: body.name };
    }
  }

  function makeApp() {
    return buildHono({
      modules: [{ module: class ItemsModule {}, controllers: [ItemsController] }],
      container: new Container(),
    });
  }

  test('passes undefined into @Body(schema.optional()) on bodyless DELETE', async () => {
    const app = makeApp();
    const res = await app.fetch(new Request('http://localhost/items/123', { method: 'DELETE' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: null });
  });

  test('passes undefined on whitespace-only body for optional schema', async () => {
    const app = makeApp();
    const res = await app.fetch(
      new Request('http://localhost/items/123', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '   \n\t ',
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: null });
  });

  test('parses valid JSON for optional schema', async () => {
    const app = makeApp();
    const res = await app.fetch(
      new Request('http://localhost/items/123', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deleteFiles: true }),
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: { deleteFiles: true } });
  });

  test('fails with 400 Invalid JSON body on non-empty malformed JSON', async () => {
    const app = makeApp();
    const res = await app.fetch(
      new Request('http://localhost/items/123', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{not-valid-json',
      }),
    );

    expect(res.status).toBe(400);
    const payload = (await res.json()) as ErrorResponse;
    expect(payload.errorCode).toBe('VALIDATION_ERROR');
    expect(payload.message).toBe('Invalid JSON body');
  });

  test('fails with 400 VALIDATION_ERROR on empty body when schema is required', async () => {
    const app = makeApp();
    const res = await app.fetch(new Request('http://localhost/items', { method: 'POST' }));

    expect(res.status).toBe(400);
    const payload = (await res.json()) as ErrorResponse;
    expect(payload.errorCode).toBe('VALIDATION_ERROR');
    expect(payload.message).toBe('Validation failed for body');
  });
});

describe('duplicate route detection', () => {
  test('throws DuplicateRouteException on duplicate (METHOD, path) across controllers', () => {
    @Controller('orgs/:orgId/sources')
    class FirstController {
      @Post(':sourceId/git/init')
      init(): object {
        return { ok: true };
      }
    }

    @Controller('orgs/:orgId/sources/:sourceId/git')
    class SecondController {
      @Post('init')
      init(): object {
        return { ok: true };
      }
    }

    expect(() =>
      buildHono({
        modules: [{ module: class DupModule {}, controllers: [FirstController, SecondController] }],
        container: new Container(),
      }),
    ).toThrow(DuplicateRouteException);
  });

  test('throws DuplicateRouteException on equivalent parameterized paths with different param names', () => {
    @Controller('widgets')
    class ParamCollisionController {
      @Get(':id')
      byId(): object {
        return { ok: 1 };
      }

      @Get(':widgetId')
      byWidgetId(): object {
        return { ok: 2 };
      }
    }

    expect(() =>
      buildHono({
        modules: [{ module: class ParamDupModule {}, controllers: [ParamCollisionController] }],
        container: new Container(),
      }),
    ).toThrow(DuplicateRouteException);
  });

  test('allows distinct methods on the same path and static routes alongside param routes', () => {
    @Controller('widgets')
    class ValidController {
      @Get('special')
      special(): object {
        return { special: true };
      }

      @Get(':id')
      byId(): object {
        return { special: false };
      }

      @Delete(':id')
      remove(): void {}
    }

    expect(() =>
      buildHono({
        modules: [{ module: class ValidModule {}, controllers: [ValidController] }],
        container: new Container(),
      }),
    ).not.toThrow();
  });
});

describe('body limit enforcement', () => {
  const EchoSchema = z.object({ data: z.string() });
  const TWO_MIB = 2 * 1024 * 1024;
  const THREE_MIB = 3 * 1024 * 1024;

  @Controller('limits')
  class DefaultLimitController {
    @Post('default')
    defaultRoute(@Body(EchoSchema) body: z.infer<typeof EchoSchema>): object {
      return { length: body.data.length };
    }

    @BodyLimit(TWO_MIB)
    @Post('upload')
    uploadRoute(@Body(EchoSchema) body: z.infer<typeof EchoSchema>): object {
      return { length: body.data.length };
    }
  }

  @BodyLimit(THREE_MIB)
  @Controller('class-limits')
  class ClassLimitController {
    @Post('inherited')
    inherited(@Body(EchoSchema) body: z.infer<typeof EchoSchema>): object {
      return { length: body.data.length };
    }

    @BodyLimit(64)
    @Post('tight')
    tight(@Body(EchoSchema) body: z.infer<typeof EchoSchema>): object {
      return { length: body.data.length };
    }
  }

  function makeApp() {
    return buildHono({
      modules: [
        {
          module: class LimitsModule {},
          controllers: [DefaultLimitController, ClassLimitController],
        },
      ],
      container: new Container(),
    });
  }

  test('default limit is 1 MiB and rejects >1 MiB JSON payloads with 413', async () => {
    expect(DEFAULT_MAX_REQUEST_BODY_BYTES).toBe(1 * 1024 * 1024);
    const app = makeApp();

    const okPayload = JSON.stringify({ data: 'a'.repeat(512 * 1024) });
    const okRes = await app.fetch(
      new Request('http://localhost/limits/default', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: okPayload,
      }),
    );
    expect(okRes.status).toBe(201);

    const largePayload = JSON.stringify({ data: 'a'.repeat(DEFAULT_MAX_REQUEST_BODY_BYTES + 1) });
    const tooLargeRes = await app.fetch(
      new Request('http://localhost/limits/default', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: largePayload,
      }),
    );
    expect(tooLargeRes.status).toBe(413);
    const err = (await tooLargeRes.json()) as ErrorResponse;
    expect(err.errorCode).toBe('PAYLOAD_TOO_LARGE');
  });

  test('@BodyLimit on a method overrides the 1 MiB default and still enforces its own ceiling', async () => {
    const app = makeApp();
    const onePointFiveMiB = JSON.stringify({ data: 'b'.repeat(Math.floor(1.5 * 1024 * 1024)) });
    const okRes = await app.fetch(
      new Request('http://localhost/limits/upload', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: onePointFiveMiB,
      }),
    );
    expect(okRes.status).toBe(201);

    const overTwoMiB = JSON.stringify({ data: 'b'.repeat(TWO_MIB + 1) });
    const overRes = await app.fetch(
      new Request('http://localhost/limits/upload', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: overTwoMiB,
      }),
    );
    expect(overRes.status).toBe(413);
  });

  test('@BodyLimit on controller class applies to methods and method decorator overrides class', async () => {
    const app = makeApp();
    const twoPointFiveMiB = JSON.stringify({ data: 'c'.repeat(Math.floor(2.5 * 1024 * 1024)) });
    const inheritedRes = await app.fetch(
      new Request('http://localhost/class-limits/inherited', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: twoPointFiveMiB,
      }),
    );
    expect(inheritedRes.status).toBe(201);

    const overTight = JSON.stringify({ data: 'd'.repeat(100) });
    const tightRes = await app.fetch(
      new Request('http://localhost/class-limits/tight', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: overTight,
      }),
    );
    expect(tightRes.status).toBe(413);
  });

  test('@BodyLimit rejects non-positive or non-integer limits', () => {
    expect(() => BodyLimit(0)).toThrow(RangeError);
    expect(() => BodyLimit(-1)).toThrow(RangeError);
    expect(() => BodyLimit(1.5)).toThrow(RangeError);
  });
});
