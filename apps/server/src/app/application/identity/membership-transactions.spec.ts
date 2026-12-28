import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import {
  type IdentityTransactionOptions,
  IdentityTransactionPort,
} from '../../domain/identity/identity-transaction.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutAdapter } from '../../infra/fs-layout/host-fs-layout.adapter.ts';
import { IdentityAuditAdapter } from '../../infra/identity-sqlite/identity-audit.adapter.ts';
import { MembershipRepositoryAdapter } from '../../infra/identity-sqlite/membership-repository.adapter.ts';
import { SessionStoreAdapter } from '../../infra/identity-sqlite/session-repository.adapter.ts';
import { UserRepositoryAdapter } from '../../infra/identity-sqlite/user-repository.adapter.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { IdentityTransactionStore } from '../../infra/persistence/transaction/identity-transaction.store.ts';
import { ORG_OWNER_ADVISORY_LOCK_NAMESPACE } from './last-owner.guard.ts';
import { RemoveMembershipUseCase } from './remove-membership.use-case.ts';
import { UpdateMembershipUseCase } from './update-membership.use-case.ts';

const ORG = 'org-race';
const NOW = '2026-06-01T00:00:00.000Z';

function configAt(home: string): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '', previewSubdomainPrefix: 'preview' },
    githubApp: {
      appId: '',
      privateKey: '',
      clientId: '',
      clientSecret: '',
      webhookSecret: '',
      appSlug: '',
    },
  };
}

function ownerPrincipal(userId: string): Principal {
  return {
    kind: 'user',
    userId,
    orgId: ORG,
    capabilities: ['org.delete', 'member.manage'],
    isHostAdmin: false,
  };
}

describe('membership last-owner transactional serialization', () => {
  let home = '';
  let provider: SqlitePersistenceProvider | undefined;

  afterEach(async () => {
    await provider?.onModuleDestroy();
    provider = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  async function setupSqliteOwners() {
    home = mkdtempSync(join(tmpdir(), 'harnesys-membership-tx-'));
    const layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    const transactions = new IdentityTransactionStore(provider);
    const users = new UserRepositoryAdapter(provider);
    const memberships = new MembershipRepositoryAdapter(provider);
    const sessions = new SessionStoreAdapter(provider);
    const audit = new IdentityAuditAdapter(provider);
    for (const id of ['owner-1', 'owner-2']) {
      await users.insert({
        id,
        login: id,
        name: id,
        passwordHash: 'hash',
        createdAt: NOW,
      });
      await memberships.upsert({
        userId: id,
        orgId: ORG,
        capabilities: ['org.delete', 'member.manage'],
        updatedAt: NOW,
      });
    }
    const update = new UpdateMembershipUseCase(
      memberships,
      audit,
      { afterUserWrite: async () => {} } as never,
      transactions,
    );
    const remove = new RemoveMembershipUseCase(
      memberships,
      sessions,
      audit,
      { afterUserRemoval: async () => {} } as never,
      { findByRef: async () => null } as never,
      { removeActor: async () => {} } as never,
      { departActor: async () => ({ actorId: 'a', issueIds: [] }) } as never,
      {
        departActor: async () => ({ actorId: 'a', threadIds: [], promotedThreadIds: [] }),
      } as never,
      {
        compute: async () => ({
          actorId: 'a',
          units: [],
          openAssignments: 0,
          ownedAgents: [],
          chatThreads: 0,
          ownedChatThreads: 0,
          escalationSteps: [],
        }),
      } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { child: () => ({ warn: () => {} }) } as never,
      transactions,
    );
    return { memberships, update, remove };
  }

  test('concurrent RemoveMembershipUseCase calls never leave 0 owners', async () => {
    const { memberships, remove } = await setupSqliteOwners();

    const results = await Promise.allSettled([
      remove.execute({
        principal: ownerPrincipal('owner-1'),
        orgId: ORG,
        userId: 'owner-2',
        acknowledge: true,
      }),
      remove.execute({
        principal: ownerPrincipal('owner-2'),
        orgId: ORG,
        userId: 'owner-1',
        acknowledge: true,
      }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const remainingOwners = (await memberships.listByOrg(ORG)).filter((m) =>
      m.capabilities.includes('org.delete'),
    );
    expect(remainingOwners).toHaveLength(1);
  });

  test('concurrent UpdateMembershipUseCase demotions never leave 0 owners', async () => {
    const { memberships, update } = await setupSqliteOwners();

    const results = await Promise.allSettled([
      update.execute({
        principal: ownerPrincipal('owner-1'),
        orgId: ORG,
        userId: 'owner-2',
        capabilities: ['member.manage'],
      }),
      update.execute({
        principal: ownerPrincipal('owner-2'),
        orgId: ORG,
        userId: 'owner-1',
        capabilities: ['member.manage'],
      }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const remainingOwners = (await memberships.listByOrg(ORG)).filter((m) =>
      m.capabilities.includes('org.delete'),
    );
    expect(remainingOwners).toHaveLength(1);
  });

  test('runs assertAcknowledged before entering the org-scoped identity advisory lock', async () => {
    const events: string[] = [];
    const seenOptions: Array<IdentityTransactionOptions | undefined> = [];
    const tx = new (class extends IdentityTransactionPort {
      async run<T>(work: () => Promise<T>, options?: IdentityTransactionOptions): Promise<T> {
        events.push('tx:enter');
        seenOptions.push(options);
        try {
          return await work();
        } finally {
          events.push('tx:exit');
        }
      }
    })();
    const remove = new RemoveMembershipUseCase(
      {
        findByUserAndOrg: async () => ({
          userId: 'member-1',
          orgId: ORG,
          capabilities: ['member.manage'],
          updatedAt: NOW,
        }),
        listByOrg: async () => [],
        listByUser: async () => [],
        remove: async () => {
          events.push('membership:remove');
        },
      } as never,
      {
        revokeUserFamilies: async () => {
          events.push('sessions:revoke');
        },
      } as never,
      {
        append: async () => {
          events.push('audit:append');
        },
      } as never,
      {
        afterUserRemoval: async () => {
          events.push('actor:depart');
        },
      } as never,
      { findByRef: async () => null } as never,
      { removeActor: async () => {} } as never,
      { departActor: async () => ({ actorId: 'a', issueIds: [] }) } as never,
      {
        departActor: async () => ({ actorId: 'a', threadIds: [], promotedThreadIds: [] }),
      } as never,
      {
        compute: async () => {
          events.push('impact:compute');
          return {
            actorId: 'a',
            units: [],
            openAssignments: 0,
            ownedAgents: [],
            chatThreads: 0,
            ownedChatThreads: 0,
            escalationSteps: [],
          };
        },
      } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { deleteByActor: async () => 0 } as never,
      { child: () => ({ warn: () => {} }) } as never,
      tx,
    );

    await remove.execute({
      principal: ownerPrincipal('owner-1'),
      orgId: ORG,
      userId: 'member-1',
    });

    expect(seenOptions).toEqual([
      { advisoryLock: { namespace: ORG_OWNER_ADVISORY_LOCK_NAMESPACE, key: ORG } },
    ]);
    expect(events).toEqual([
      'impact:compute',
      'tx:enter',
      'membership:remove',
      'sessions:revoke',
      'audit:append',
      'tx:exit',
      'actor:depart',
    ]);
  });
});
