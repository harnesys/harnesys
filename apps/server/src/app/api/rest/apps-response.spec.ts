import { describe, expect, test } from 'bun:test';
import { createRequestContext, runWithRequestContext } from '@harnesys/brix';
import { InvalidFieldsException } from '../../domain/apps/errors.ts';
import { appsResponse } from './apps-response.ts';

describe('appsResponse error envelope', () => {
  test('returns AppsException in the standard error envelope', async () => {
    const store = new Map<string, unknown>();
    const context = createRequestContext(new Request('http://localhost/api/orgs/org-1/apps'), {
      get: (key) => store.get(key),
      set: (key, value) => store.set(key, value),
    });
    const response = await runWithRequestContext(context, () =>
      appsResponse(() => {
        throw new InvalidFieldsException({ endpoint: 'required' });
      }),
    );
    expect(response).toBeInstanceOf(Response);
    if (!(response instanceof Response)) {
      return;
    }
    expect(response.status).toBe(422);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      statusCode: 422,
      errorCode: 'invalid_fields',
      message: 'Invalid fields',
      path: '/api/orgs/org-1/apps',
      details: { fields: { endpoint: 'required' } },
    });
    expect(typeof body.timestamp).toBe('string');
  });
});
