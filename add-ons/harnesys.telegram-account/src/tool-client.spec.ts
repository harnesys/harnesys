import { describe, expect, test } from 'bun:test';
import { type AddonContext, AddonError } from '@harnesys/sdk';
import type { FeedCredentials } from './credentials.ts';
import type { FeedClient } from './telegram-types.ts';
import { createSharedClientRunner } from './tool-client.ts';

interface FakeClient extends FeedClient {
  readonly session: string;
  closed: boolean;
}

function makeFakeClient(credentials: FeedCredentials): FakeClient {
  const partial: Partial<FakeClient> = {
    session: credentials.session,
    closed: false,
    close: async () => {
      partial.closed = true;
    },
  };
  return partial as FakeClient;
}

function makeOrgContext(orgId: string, accountId: string, session: string): AddonContext {
  const partial: Partial<AddonContext> = {
    meta: {
      orgId,
      correlationId: `corr-${orgId}`,
      deadline: null,
      principal: { type: 'system' as const },
      locale: 'en',
    },
    signal: new AbortController().signal,
    accounts: {
      list: async () => [
        { accountId, label: accountId, externalAccountId: accountId, status: 'active' },
      ],
      access: async () => ({
        credentials: { session },
        app: {
          kind: 'telegram-app',
          values: { apiId: 12345 },
          credentials: { apiHash: 'hash-value' },
        },
      }),
      report: async () => undefined,
    },
  };
  return partial as AddonContext;
}

describe('telegram-account tool-client per-org isolation', () => {
  test('maintains isolated MTProto client holders and queues per org without thrashing', async () => {
    const opened: FakeClient[] = [];
    const runner = createSharedClientRunner(async (credentials) => {
      const client = makeFakeClient(credentials);
      opened.push(client);
      return client;
    });

    const ctxA = makeOrgContext('org-a', 'acc-a', 'session-a');
    const ctxB = makeOrgContext('org-b', 'acc-b', 'session-b');

    let releaseA: () => void = () => undefined;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });

    // Org A holds its queue while Org B runs concurrently without waiting or closing Org A's client.
    const inFlightA = runner.withSharedClient(ctxA, async (client) => {
      await gateA;
      return (client as FakeClient).session;
    });

    const resultB = await runner.withSharedClient(ctxB, async (client) => {
      return (client as FakeClient).session;
    });
    expect(resultB).toBe('session-b');

    releaseA();
    expect(await inFlightA).toBe('session-a');

    // Subsequent calls reuse each org's cached client without reopening or closing the other org.
    const secondA = await runner.withSharedClient(ctxA, async (c) => (c as FakeClient).session);
    const secondB = await runner.withSharedClient(ctxB, async (c) => (c as FakeClient).session);
    expect(secondA).toBe('session-a');
    expect(secondB).toBe('session-b');
    expect(opened.length).toBe(2);
    expect(opened[0]?.closed).toBe(false);
    expect(opened[1]?.closed).toBe(false);
  });

  test('credential rotation or account_failed in Org A only closes Org A client', async () => {
    const opened: FakeClient[] = [];
    const runner = createSharedClientRunner(async (credentials) => {
      const client = makeFakeClient(credentials);
      opened.push(client);
      return client;
    });

    const ctxA1 = makeOrgContext('org-a', 'acc-a', 'session-a-1');
    const ctxA2 = makeOrgContext('org-a', 'acc-a', 'session-a-2');
    const ctxB = makeOrgContext('org-b', 'acc-b', 'session-b');

    await runner.withSharedClient(ctxA1, async () => undefined);
    await runner.withSharedClient(ctxB, async () => undefined);
    const clientA1 = opened[0] as FakeClient;
    const clientB = opened[1] as FakeClient;

    // Rotating Org A's session closes clientA1, leaves clientB open.
    await runner.withSharedClient(ctxA2, async () => undefined);
    const clientA2 = opened[2] as FakeClient;
    expect(clientA1.closed).toBe(true);
    expect(clientA2.closed).toBe(false);
    expect(clientB.closed).toBe(false);

    // account_failed in Org A drops clientA2, leaves clientB open.
    await expect(
      runner.withSharedClient(ctxA2, async () => {
        throw new AddonError('account_failed', { detail: 'revoked' });
      }),
    ).rejects.toThrow();
    expect(clientA2.closed).toBe(true);
    expect(clientB.closed).toBe(false);

    // Org B still reuses its live client.
    await runner.withSharedClient(ctxB, async (client) => {
      expect(client).toBe(clientB);
    });
    expect(opened.length).toBe(3);
  });
});
