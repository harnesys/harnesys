import { randomUUID } from 'node:crypto';
import { TicketKeyStoreAdapter } from '../org-sqlite/ticket-key.adapter.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import { postgresConfig, uniqueId } from '../persistence/postgres/postgres-run-path.fixture.ts';
import { IdentityTransactionStore } from '../persistence/transaction/identity-transaction.store.ts';
import { IdentityAuditAdapter } from './identity-audit.adapter.ts';
import { IdentityLinkAdapter } from './identity-link.adapter.ts';
import { MembershipRepositoryAdapter } from './membership-repository.adapter.ts';
import { OwnerInitStoreAdapter } from './owner-init-store.adapter.ts';
import { PasswordHasherAdapter } from './password-hasher.adapter.ts';
import { SessionStoreAdapter } from './session-repository.adapter.ts';
import { UserInviteRepositoryAdapter } from './user-invite-repository.adapter.ts';
import { LoginAttemptStoreAdapter, UserRepositoryAdapter } from './user-repository.adapter.ts';

const T0 = '2026-01-01T00:00:00.000Z';

export interface PostgresIdentityFixture {
  readonly provider: PostgresPersistenceProvider;
  readonly users: UserRepositoryAdapter;
  readonly attempts: LoginAttemptStoreAdapter;
  readonly memberships: MembershipRepositoryAdapter;
  readonly sessions: SessionStoreAdapter;
  readonly invites: UserInviteRepositoryAdapter;
  readonly links: IdentityLinkAdapter;
  readonly audit: IdentityAuditAdapter;
  readonly hasher: PasswordHasherAdapter;
  readonly tickets: TicketKeyStoreAdapter;
  readonly transactions: IdentityTransactionStore;
  readonly ownerInit: OwnerInitStoreAdapter;
  orgId: (label: string) => string;
  seedUser: (label: string) => Promise<string>;
  trackUser: (login: string, userId?: string) => void;
  dispose: () => Promise<void>;
}

export function createPostgresIdentityFixture(databaseUrl: string): PostgresIdentityFixture {
  const provider = new PostgresPersistenceProvider(postgresConfig(databaseUrl));
  const users = new UserRepositoryAdapter(provider);
  const userIds = new Set<string>();
  const logins = new Set<string>();
  const orgIds = new Set<string>();

  return {
    provider,
    users,
    attempts: new LoginAttemptStoreAdapter(provider),
    memberships: new MembershipRepositoryAdapter(provider),
    sessions: new SessionStoreAdapter(provider),
    invites: new UserInviteRepositoryAdapter(provider),
    links: new IdentityLinkAdapter(provider),
    audit: new IdentityAuditAdapter(provider),
    hasher: new PasswordHasherAdapter(),
    tickets: new TicketKeyStoreAdapter(provider),
    transactions: new IdentityTransactionStore(provider),
    ownerInit: new OwnerInitStoreAdapter(provider),
    orgId: (label) => {
      const id = uniqueId(`p4-identity-${label}`);
      orgIds.add(id);
      return id;
    },
    seedUser: async (label) => {
      const id = randomUUID();
      const login = uniqueId(`p4-identity-${label}`);
      userIds.add(id);
      logins.add(login);
      await users.insert({
        id,
        login,
        name: label,
        passwordHash: `hash-${login}`,
        createdAt: T0,
      });
      return id;
    },
    trackUser: (login, userId) => {
      logins.add(login);
      if (userId !== undefined) {
        userIds.add(userId);
      }
    },
    dispose: () => dispose(provider, userIds, logins, orgIds),
  };
}

async function dispose(
  provider: PostgresPersistenceProvider,
  userIds: Set<string>,
  logins: Set<string>,
  orgIds: Set<string>,
): Promise<void> {
  const identity = await provider.openIdentity();
  const ids = [...userIds];
  const signIns = [...logins];
  const orgs = [...orgIds];
  if (ids.length > 0) {
    const families = await identity.kysely
      .selectFrom('sessions')
      .select('family_id')
      .where('user_id', 'in', ids)
      .execute();
    if (families.length > 0) {
      await identity.kysely
        .deleteFrom('consumed_refreshes')
        .where(
          'family_id',
          'in',
          families.map((row) => row.family_id),
        )
        .execute();
    }
    await identity.kysely.deleteFrom('sessions').where('user_id', 'in', ids).execute();
    await identity.kysely.deleteFrom('identity_link_codes').where('user_id', 'in', ids).execute();
    await identity.kysely.deleteFrom('identity_links').where('user_id', 'in', ids).execute();
    await identity.kysely.deleteFrom('memberships').where('user_id', 'in', ids).execute();
    if (orgs.length > 0) {
      await identity.kysely.deleteFrom('user_invites').where('org_id', 'in', orgs).execute();
    }
    await identity.kysely
      .deleteFrom('identity_audit')
      .where('actor_id', 'in', [...ids, ...signIns])
      .execute();
    await identity.kysely.deleteFrom('login_attempts').where('login', 'in', signIns).execute();
    await identity.kysely.deleteFrom('identity_singleton').where('value', 'in', ids).execute();
    await identity.kysely.deleteFrom('users').where('id', 'in', ids).execute();
  }
  const firstOrg = orgs[0];
  if (firstOrg !== undefined) {
    const org = await provider.openOrg(firstOrg);
    await org.kysely.deleteFrom('org_ticket_keys').where('org_id', 'in', orgs).execute();
  }
  await provider.onModuleDestroy();
}
