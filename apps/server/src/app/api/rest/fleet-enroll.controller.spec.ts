import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { Brix, Injectable, Logger } from '@harnesys/brix';
import { INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH } from '@harnesys/contracts';
import { CreateExecutionProfileUseCase } from '../../application/execution-profile/create-execution-profile.use-case.ts';
import { DeleteExecutionProfileUseCase } from '../../application/execution-profile/delete-execution-profile.use-case.ts';
import { GetExecutionProfileUseCase } from '../../application/execution-profile/get-execution-profile.use-case.ts';
import { ListExecutionProfilesUseCase } from '../../application/execution-profile/list-execution-profiles.use-case.ts';
import { SetDefaultExecutionProfileUseCase } from '../../application/execution-profile/set-default-execution-profile.use-case.ts';
import { SetDefaultHostSandboxModeUseCase } from '../../application/execution-profile/set-default-host-sandbox-mode.use-case.ts';
import { SetExecutionProfileNodesUseCase } from '../../application/execution-profile/set-execution-profile-nodes.use-case.ts';
import { UpdateExecutionProfileUseCase } from '../../application/execution-profile/update-execution-profile.use-case.ts';
import { ClaimWorkUseCase } from '../../application/fleet/claim-work.use-case.ts';
import { ConnectInfoUseCase } from '../../application/fleet/connect-info.use-case.ts';
import { EnrollOnRelayUseCase } from '../../application/fleet/enroll-on-relay.use-case.ts';
import { ExecuteWorkerOrgOperationUseCase } from '../../application/fleet/execute-worker-org-operation.use-case.ts';
import { FetchRunAttachmentUseCase } from '../../application/fleet/fetch-run-attachment.use-case.ts';
import { generateInviteCode } from '../../application/fleet/generate-invite-code.ts';
import { HeartbeatUseCase } from '../../application/fleet/heartbeat.use-case.ts';
import {
  ENROLL_RATE_LIMIT_PER_IP,
  ENROLL_RATE_LIMIT_PER_ORG,
} from '../../application/fleet/invite-rate-limit.ts';
import { IssueInviteUseCase } from '../../application/fleet/issue-invite.use-case.ts';
import { ListFleetNodesUseCase } from '../../application/fleet/list-fleet-nodes.use-case.ts';
import { ListInvitesUseCase } from '../../application/fleet/list-invites.use-case.ts';
import { ResolveFleetSecretsUseCase } from '../../application/fleet/resolve-fleet-secrets.use-case.ts';
import { RevokeInviteUseCase } from '../../application/fleet/revoke-invite.use-case.ts';
import { PromoteRelayUseCase } from '../../application/host/promote-relay.use-case.ts';
import type { InviteRecord } from '../../domain/fleet/invite-repository.port.ts';
import { InviteRepository } from '../../domain/fleet/invite-repository.port.ts';
import type { NodeRecord } from '../../domain/fleet/node-repository.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { FleetController } from './fleet.controller.ts';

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

function createFakeInviteRepo(
  initialInvites: Array<{ code: string; record: InviteRecord }>,
): InviteRepository {
  const invites = new Map<string, { code: string; record: InviteRecord }>(
    initialInvites.map((entry) => [
      entry.record.id,
      { code: entry.code, record: { ...entry.record } },
    ]),
  );
  return Object.assign(Object.create(InviteRepository.prototype), {
    findByCode: async (_orgId: string, code: string) =>
      [...invites.values()].find((item) => item.code === code)?.record ?? null,
    markUsed: async (_orgId: string, id: string, usedAt: string) => {
      const existing = invites.get(id);
      if (!existing || existing.record.usedAt !== null) {
        return false;
      }
      invites.set(id, { ...existing, record: { ...existing.record, usedAt } });
      return true;
    },
  });
}

function createFakeNodeRepo(): NodeRepository {
  const nodes = new Map<string, NodeRecord>();
  return Object.assign(Object.create(NodeRepository.prototype), {
    findByName: async (_orgId: string, name: string) =>
      [...nodes.values()].find((item) => item.name === name) ?? null,
    insert: async (_orgId: string, record: NodeRecord) => {
      nodes.set(record.id, record);
    },
    readOrgName: async () => 'Acme Org',
  });
}

function createFakeOrgStore(): OrgMachineStore {
  return Object.assign(Object.create(OrgMachineStore.prototype), {
    get: (orgId: string) =>
      orgId.startsWith('org-')
        ? {
            orgId,
            name: 'Acme Org',
            description: '',
            role: 'relay',
            relayUrl: null,
            localDbPath: null,
          }
        : undefined,
  });
}

function createEnrollHarness(initialInvites: Array<{ code: string; record: InviteRecord }> = []) {
  const ticketKeys: TicketKeyStore = Object.assign(Object.create(TicketKeyStore.prototype), {
    ensure: async () => 'ticket-key-1',
  });
  const audit: OrgAudit = Object.assign(Object.create(OrgAudit.prototype), {
    append: async () => {},
  });
  const transactions: OrgTransactionPort = Object.assign(
    Object.create(OrgTransactionPort.prototype),
    {
      runInTransaction: async <T>(_orgId: string, fn: () => Promise<T>) => await fn(),
    },
  );

  const enrollUseCase = new EnrollOnRelayUseCase(
    createFakeInviteRepo(initialInvites),
    createFakeNodeRepo(),
    createFakeOrgStore(),
    ticketKeys,
    audit,
    transactions,
  );

  const noop = {};
  const preloadedConfig: Record<string, unknown> = {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api' } },
    app: { name: 'Harnesys', version: '0.1.0' },
    harnesys: {
      home: '',
      masterKey: '',
      publicUrl: '',
      corsOrigins: '',
      trustedProxies: '127.0.0.1/32',
      previewSubdomainPrefix: 'preview',
    },
  };

  const app = Brix.create(
    {
      module: class FleetEnrollTestModule {},
      controllers: [FleetController],
      providers: [
        { provide: Logger, useClass: SilentLogger },
        { provide: IssueInviteUseCase, useValue: noop },
        { provide: ListInvitesUseCase, useValue: noop },
        { provide: RevokeInviteUseCase, useValue: noop },
        { provide: EnrollOnRelayUseCase, useValue: enrollUseCase },
        { provide: HeartbeatUseCase, useValue: noop },
        { provide: ListFleetNodesUseCase, useValue: noop },
        { provide: ConnectInfoUseCase, useValue: noop },
        { provide: PromoteRelayUseCase, useValue: noop },
        { provide: ResolveFleetSecretsUseCase, useValue: noop },
        { provide: ClaimWorkUseCase, useValue: noop },
        { provide: ListExecutionProfilesUseCase, useValue: noop },
        { provide: GetExecutionProfileUseCase, useValue: noop },
        { provide: CreateExecutionProfileUseCase, useValue: noop },
        { provide: UpdateExecutionProfileUseCase, useValue: noop },
        { provide: SetExecutionProfileNodesUseCase, useValue: noop },
        { provide: SetDefaultExecutionProfileUseCase, useValue: noop },
        { provide: SetDefaultHostSandboxModeUseCase, useValue: noop },
        { provide: DeleteExecutionProfileUseCase, useValue: noop },
        { provide: ExecuteWorkerOrgOperationUseCase, useValue: noop },
        { provide: FetchRunAttachmentUseCase, useValue: noop },
        { provide: MembershipRepository, useValue: noop },
      ],
    },
    { config: { preloadedConfig } },
  );

  return { handler: app.getHandler() };
}

describe('Fleet invite codes and /api/fleet/enroll rate limiting', () => {
  test('generateInviteCode produces 12-character codes from INVITE_CODE_ALPHABET', () => {
    expect(INVITE_CODE_LENGTH).toBeGreaterThanOrEqual(12);
    for (let i = 0; i < 10; i += 1) {
      const code = generateInviteCode();
      expect(code.length).toBe(INVITE_CODE_LENGTH);
      for (const ch of code) {
        expect(INVITE_CODE_ALPHABET).toContain(ch);
      }
    }
  });

  test('legacy 8-character invite codes remain accepted by POST /api/fleet/enroll', async () => {
    const legacyCode = 'ABCD2345';
    const { handler } = createEnrollHarness([
      {
        code: legacyCode,
        record: {
          id: '00000000-0000-4000-8000-000000000001',
          nodeName: 'legacy-worker',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          createdAt: new Date().toISOString(),
          usedAt: null,
        },
      },
    ]);

    const response = await handler(
      new Request('http://localhost/api/fleet/enroll', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-org-id': 'org-1',
        },
        body: JSON.stringify({ code: legacyCode, nodeName: 'legacy-worker' }),
      }),
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as { orgId: string; token: string };
    expect(body.orgId).toBe('org-1');
    expect(body.token.length).toBeGreaterThan(10);
  });

  test('enforces per-IP rate limit on POST /api/fleet/enroll with HTTP 429', async () => {
    const { handler } = createEnrollHarness();

    for (let i = 0; i < ENROLL_RATE_LIMIT_PER_IP; i += 1) {
      const res = await handler(
        new Request('http://localhost/api/fleet/enroll', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-org-id': `org-${i}`,
            'x-forwarded-for': '203.0.113.10',
          },
          body: JSON.stringify({ code: 'WRONG1234567', nodeName: 'w1' }),
        }),
      );
      expect(res.status).toBe(401);
    }

    const blocked = await handler(
      new Request('http://localhost/api/fleet/enroll', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-org-id': 'org-other',
          'x-forwarded-for': '203.0.113.10',
        },
        body: JSON.stringify({ code: 'WRONG1234567', nodeName: 'w1' }),
      }),
    );
    expect(blocked.status).toBe(429);
  });

  test('enforces per-org rate limit across distinct client IPs with HTTP 429', async () => {
    const { handler } = createEnrollHarness();
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handler });
    try {
      const url = `http://127.0.0.1:${server.port}/api/fleet/enroll`;
      for (let i = 0; i < ENROLL_RATE_LIMIT_PER_ORG; i += 1) {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-org-id': 'org-target',
            'x-forwarded-for': `198.51.100.${i + 1}`,
          },
          body: JSON.stringify({ code: 'WRONG1234567', nodeName: 'w1' }),
        });
        expect(res.status).toBe(401);
      }

      const blocked = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-org-id': 'org-target',
          'x-forwarded-for': '198.51.100.250',
        },
        body: JSON.stringify({ code: 'WRONG1234567', nodeName: 'w1' }),
      });
      expect(blocked.status).toBe(429);
    } finally {
      server.stop(true);
    }
  });
});
