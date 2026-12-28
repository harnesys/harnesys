import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type BrixEnv, ForbiddenException, UnauthorizedException } from '@harnesys/brix';
import type { PairBody, PairResponse } from '@harnesys/contracts';
import { Hono } from 'hono';
import {
  PAIR_TOKEN_HEADER,
  PairBootstrapTokenService,
} from '../../application/fleet/pair-bootstrap-token.service.ts';
import { PairWithRelayUseCase } from '../../application/fleet/pair-with-relay.use-case.ts';
import type { RetargetUseCase } from '../../application/fleet/retarget.use-case.ts';
import {
  FakeIdentities,
  FakeMachineConfig,
  FakeStore,
  FakeUsers,
  userRecord,
} from '../../application/host/promote-relay.fixtures.ts';
import type { PromoteRelayUseCase } from '../../application/host/promote-relay.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PRINCIPAL_CONTEXT_KEY } from '../guards/session.guard.ts';
import { DiscoveryController } from './discovery.controller.ts';

const PAIR_BODY: PairBody = {
  relayUrl: 'https://relay.example.test',
  inviteCode: 'invite-code-123',
  nodeName: 'worker-1',
  orgId: '11111111-1111-4111-8111-111111111111',
};

class FakePairWithRelay extends PairWithRelayUseCase {
  readonly calls: PairBody[] = [];

  constructor() {
    super(new FakeIdentities(), new FakeStore(), new FakeMachineConfig());
  }

  override async execute(body: PairBody): Promise<PairResponse> {
    this.calls.push(body);
    return {
      ok: true,
      nodeId: 'node-1',
      orgId: body.orgId,
      orgName: 'Org One',
    };
  }
}

async function invokePair(
  controller: DiscoveryController,
  options: {
    remoteAddress?: string;
    headers?: Record<string, string>;
    principal?: UserPrincipal;
  },
): Promise<PairResponse> {
  const app = new Hono<BrixEnv>();
  let outcome: { value?: PairResponse; error?: unknown } = {};
  app.post('/api/discovery/pair', async (c) => {
    if (options.principal !== undefined) {
      c.set(PRINCIPAL_CONTEXT_KEY, options.principal);
    }
    try {
      outcome = { value: await controller.pair(PAIR_BODY, c) };
    } catch (error) {
      outcome = { error };
    }
    return c.text('done');
  });
  const server =
    options.remoteAddress === undefined
      ? undefined
      : {
          requestIP: () => ({
            address: options.remoteAddress ?? '',
            family: options.remoteAddress?.includes(':') ? 'IPv6' : 'IPv4',
            port: 54321,
          }),
        };
  await app.fetch(
    new Request('http://127.0.0.1:47474/api/discovery/pair', {
      method: 'POST',
      headers: options.headers,
    }),
    server,
  );
  if (outcome.error !== undefined) {
    throw outcome.error;
  }
  if (outcome.value === undefined) {
    throw new Error('Expected pair handler to run');
  }
  return outcome.value;
}

describe('DiscoveryController.pair & PairBootstrapTokenService', () => {
  let home: string;
  let layout: HostFsLayoutPort;
  let users: FakeUsers;
  let orgs: FakeStore;
  let pairTokens: PairBootstrapTokenService;
  let pairWithRelay: FakePairWithRelay;
  let controller: DiscoveryController;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-discovery-pair-'));
    layout = {
      home: () => home,
      ensureHome: () => {
        mkdirSync(home, { recursive: true, mode: 0o700 });
      },
    } as HostFsLayoutPort;
    users = new FakeUsers();
    orgs = new FakeStore();
    pairTokens = new PairBootstrapTokenService(layout, users, orgs);
    pairWithRelay = new FakePairWithRelay();
    controller = new DiscoveryController(
      pairWithRelay,
      {} as RetargetUseCase,
      {} as PromoteRelayUseCase,
      users,
      orgs,
      pairTokens,
    );
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  test('onModuleInit creates <home>/run/pair.token with mode 0600 on empty host and removes it once initialized', async () => {
    const token = await pairTokens.syncOnBoot();
    expect(token).not.toBeNull();
    const tokenPath = pairTokens.tokenPath();
    expect(existsSync(tokenPath)).toBe(true);
    expect(statSync(tokenPath).mode & 0o777).toBe(0o600);
    expect(pairTokens.verify(token)).toBe(true);
    expect(pairTokens.verify('wrong-token')).toBe(false);

    users.rows.push(userRecord('u-owner', '2026-01-01T00:00:00.000Z', true));
    expect(await pairTokens.syncOnBoot()).toBeNull();
    expect(existsSync(tokenPath)).toBe(false);
  });

  test('verify refuses symlinked pair.token', async () => {
    mkdirSync(join(home, 'run'), { recursive: true });
    const target = join(home, 'other');
    await Bun.write(target, 'secret-token');
    symlinkSync(target, pairTokens.tokenPath());
    expect(pairTokens.verify('secret-token')).toBe(false);
  });

  test('first-boot + loopback + valid pair.token + no forwarded headers succeeds and clears token', async () => {
    const token = await pairTokens.syncOnBoot();
    expect(token).not.toBeNull();
    const result = await invokePair(controller, {
      remoteAddress: '127.0.0.1',
      headers: { [PAIR_TOKEN_HEADER]: token ?? '' },
    });
    expect(result).toEqual({
      ok: true,
      nodeId: 'node-1',
      orgId: PAIR_BODY.orgId,
      orgName: 'Org One',
    });
    expect(pairWithRelay.calls).toHaveLength(1);
    expect(existsSync(pairTokens.tokenPath())).toBe(false);
  });

  test('first-boot pair rejects wrong/missing token, forwarded headers, and non-loopback peers', async () => {
    const token = await pairTokens.syncOnBoot();
    expect(token).not.toBeNull();

    await expect(invokePair(controller, { remoteAddress: '127.0.0.1' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    await expect(
      invokePair(controller, {
        remoteAddress: '127.0.0.1',
        headers: { [PAIR_TOKEN_HEADER]: 'invalid-token' },
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      invokePair(controller, {
        remoteAddress: '127.0.0.1',
        headers: {
          [PAIR_TOKEN_HEADER]: token ?? '',
          'x-forwarded-for': '203.0.113.10',
        },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      invokePair(controller, {
        remoteAddress: '127.0.0.1',
        headers: {
          [PAIR_TOKEN_HEADER]: token ?? '',
          forwarded: 'for=203.0.113.10',
        },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      invokePair(controller, {
        remoteAddress: '10.0.0.5',
        headers: { [PAIR_TOKEN_HEADER]: token ?? '' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(pairWithRelay.calls).toHaveLength(0);
  });

  test('anonymous pair is rejected once an owner or org exists even with loopback and token', async () => {
    const token = await pairTokens.syncOnBoot();
    users.rows.push(userRecord('u-owner', '2026-01-01T00:00:00.000Z', true));

    await expect(
      invokePair(controller, {
        remoteAddress: '127.0.0.1',
        headers: { [PAIR_TOKEN_HEADER]: token ?? '' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    users.rows.length = 0;
    orgs.entry = {
      orgId: 'org-existing',
      name: 'Existing',
      description: '',
      role: 'relay',
    };
    await expect(
      invokePair(controller, {
        remoteAddress: '127.0.0.1',
        headers: { [PAIR_TOKEN_HEADER]: token ?? '' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(pairWithRelay.calls).toHaveLength(0);
  });

  test('authenticated pair allows host-admin and rejects viewer or non-host-admin org owner', async () => {
    const nonHostAdminOwner: UserPrincipal = {
      kind: 'user',
      userId: 'u-org-owner',
      orgId: 'org-1',
      capabilities: [...ROLE_PRESETS.owner],
      isHostAdmin: false,
    };
    await expect(invokePair(controller, { principal: nonHostAdminOwner })).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const viewer: UserPrincipal = {
      kind: 'user',
      userId: 'u-viewer',
      orgId: 'org-1',
      capabilities: [...ROLE_PRESETS.viewer],
      isHostAdmin: false,
    };
    await expect(invokePair(controller, { principal: viewer })).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const hostAdmin: UserPrincipal = {
      kind: 'user',
      userId: 'u-admin',
      orgId: '',
      capabilities: ['host.promote'],
      isHostAdmin: true,
    };
    const result = await invokePair(controller, { principal: hostAdmin });
    expect(result.ok).toBe(true);
    expect(pairWithRelay.calls).toHaveLength(1);
  });
});
