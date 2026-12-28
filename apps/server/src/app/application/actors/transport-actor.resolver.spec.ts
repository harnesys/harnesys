import { describe, expect, test } from 'bun:test';
import type {
  ConsumedIdentityLinkCode,
  ConsumeIdentityLinkCodeInput,
  IdentityLinkRecord,
  IssueIdentityLinkCodeInput,
  LinkIdentityInput,
} from '../../domain/identity/identity-link.port.ts';
import { IdentityLinkRepository } from '../../domain/identity/identity-link.port.ts';
import {
  type NotificationTargetHarness,
  notificationTargetHarness,
} from '../notifications/notification-target.fixture.ts';
import { TransportActorResolver } from './transport-actor.resolver.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

class FakeLinks extends IdentityLinkRepository {
  readonly rows = new Map<string, IdentityLinkRecord>();

  async link(input: LinkIdentityInput): Promise<IdentityLinkRecord> {
    const record: IdentityLinkRecord = {
      userId: input.userId,
      provider: input.provider,
      providerUserId: input.providerUserId,
      displayName: input.displayName ?? null,
      handle: input.handle ?? null,
      createdAt: input.at,
      updatedAt: input.at,
    };
    this.rows.set(`${input.provider}:${input.providerUserId}`, record);
    return record;
  }

  async findByIdentity(
    provider: string,
    providerUserId: string,
  ): Promise<IdentityLinkRecord | null> {
    return this.rows.get(`${provider}:${providerUserId}`) ?? null;
  }

  async findForUser(): Promise<IdentityLinkRecord | null> {
    return null;
  }

  async listByUser(): Promise<IdentityLinkRecord[]> {
    return [];
  }

  async unlink(): Promise<void> {}

  async issueCode(_input: IssueIdentityLinkCodeInput): Promise<void> {}

  async consumeCode(
    _input: ConsumeIdentityLinkCodeInput,
  ): Promise<ConsumedIdentityLinkCode | null> {
    return null;
  }
}

async function addUser(
  harness: NotificationTargetHarness,
  id: string,
  capabilities: string[] = ['desk.read'],
): Promise<string> {
  harness.users.items.set(id, {
    id,
    login: id,
    name: id,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt: NOW,
    updatedAt: NOW,
    isHostAdmin: false,
  });
  harness.memberships.items.push({ userId: id, orgId: ORG, capabilities, updatedAt: NOW });
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error(`actor missing for ${id}`);
  }
  return actor.id;
}

function harness(): {
  env: NotificationTargetHarness;
  links: FakeLinks;
  resolver: TransportActorResolver;
} {
  const env = notificationTargetHarness();
  const links = new FakeLinks();
  return {
    env,
    links,
    resolver: new TransportActorResolver(links, env.actors, env.directory),
  };
}

describe('TransportActorResolver', () => {
  test('a linked sender resolves to their user actor', async () => {
    const { env, links, resolver } = harness();
    const alice = await addUser(env, 'alice');
    await addUser(env, 'bob');
    await links.link({
      userId: 'alice',
      provider: 'telegram',
      providerUserId: 'tg-1',
      displayName: 'Alice',
      at: NOW,
    });
    const resolution = await resolver.resolve(ORG, 'telegram', {
      providerUserId: 'tg-1',
      displayName: 'Alice',
    });
    expect(resolution).toEqual({ kind: 'resolved', actor: expect.objectContaining({ id: alice }) });
  });

  test('an unlinked answer is attributed when the org has exactly one active person', async () => {
    const { env, resolver } = harness();
    const alice = await addUser(env, 'alice');
    const resolution = await resolver.resolve(ORG, 'telegram', {
      providerUserId: 'tg-unknown',
      displayName: 'Unknown',
    });
    expect(resolution).toEqual({ kind: 'resolved', actor: expect.objectContaining({ id: alice }) });
  });

  test('an unlinked answer is refused in a multi-person org', async () => {
    const { env, resolver } = harness();
    await addUser(env, 'alice');
    await addUser(env, 'bob');
    const resolution = await resolver.resolve(ORG, 'telegram', {
      providerUserId: 'tg-unknown',
      displayName: 'Unknown',
    });
    expect(resolution.kind).toBe('refused');
  });

  test('a link to a non-member is refused even in a one-person org', async () => {
    const { env, links, resolver } = harness();
    await addUser(env, 'alice');
    await links.link({
      userId: 'ghost',
      provider: 'telegram',
      providerUserId: 'tg-ghost',
      at: NOW,
    });
    const resolution = await resolver.resolve(ORG, 'telegram', {
      providerUserId: 'tg-ghost',
    });
    expect(resolution.kind).toBe('refused');
  });
});
