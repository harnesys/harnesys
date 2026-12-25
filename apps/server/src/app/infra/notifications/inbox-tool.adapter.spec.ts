import { describe, expect, test } from 'bun:test';
import { createMemoryActorDirectory } from '../../application/actors/actor-directory.fixture.ts';
import { CollaborationActorResolver } from '../../application/actors/collaboration-actor.resolver.ts';
import type { SourcePathView } from '../../application/source/source-path-view.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type {
  NotificationAppendResult,
  NotificationListFilter,
  NotificationRecord,
  NotificationUnreadSummary,
} from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { InboxToolAdapter } from './inbox-tool.adapter.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

class InboxStore extends NotificationStorePort {
  readonly rows: NotificationRecord[] = [];
  readonly delivered: string[][] = [];
  readonly read: string[] = [];

  seed(row: Pick<NotificationRecord, 'id' | 'title'> & Partial<NotificationRecord>): void {
    this.rows.push({
      orgId: ORG,
      channel: 'inbox',
      text: '',
      fields: [],
      readAt: null,
      createdAt: NOW,
      instanceId: null,
      recipientActorId: null,
      kind: 'system',
      sourceKind: null,
      sourceId: null,
      deliveredAt: null,
      ...row,
      archivedAt: row.archivedAt ?? null,
    });
  }

  async append(): Promise<NotificationAppendResult> {
    throw new Error('not used');
  }
  async list(): Promise<NotificationRecord[]> {
    return this.rows;
  }
  async listForActor(
    _orgId: string,
    actorId: string,
    filter?: NotificationListFilter,
  ): Promise<NotificationRecord[]> {
    return this.rows
      .filter((row) => row.recipientActorId === actorId || row.recipientActorId === null)
      .filter((row) => (filter?.unread === true ? row.readAt === null : true))
      .filter((row) =>
        filter?.archived === true ? row.archivedAt !== null : row.archivedAt === null,
      )
      .slice(0, filter?.limit ?? 50);
  }
  async markRead(): Promise<NotificationRecord | null> {
    return null;
  }
  async markReadForActor(
    _orgId: string,
    id: string,
    actorId: string,
  ): Promise<NotificationRecord | null> {
    const row = this.rows.find((entry) => entry.id === id && entry.recipientActorId === actorId);
    if (row === undefined) {
      return null;
    }
    this.read.push(id);
    row.readAt = NOW;
    return row;
  }
  async markDeliveredForActor(
    _orgId: string,
    _actorId: string,
    ids: readonly string[],
  ): Promise<number> {
    this.delivered.push([...ids]);
    return ids.length;
  }
  async markAllReadForActor(): Promise<number> {
    return 0;
  }
  async deleteForActor(): Promise<boolean> {
    return false;
  }
  async archiveForActor(): Promise<NotificationRecord | null> {
    return null;
  }
  async unreadCount(): Promise<number> {
    return 0;
  }
  async unreadCountForActor(): Promise<number> {
    return this.rows.filter((row) => row.readAt === null).length;
  }
  async unreadSummaryForActor(): Promise<NotificationUnreadSummary> {
    return { unread: 2, assignments: 1, mentions: 1 };
  }
}

function agentRecord(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'Coder',
    role: 'coder',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: { packs: { core: {} } },
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function fakePort<T>(value: object): T {
  return value as T;
}

async function setup() {
  const harness = createMemoryActorDirectory();
  harness.agents.items.push(agentRecord());
  const actor = await harness.directory.ensureAgentActor(ORG, 'agent-1');
  if (actor === null) {
    throw new Error('agent actor missing');
  }
  const store = new InboxStore();
  store.seed({ id: 'notification-1', title: 'Assigned', recipientActorId: actor.id });
  const sources = fakePort<SourceRegistryPort>({
    findById: async () => null,
  });
  const sourcePaths = fakePort<SourcePathView>({
    view: async () => ({ path: null, pathKind: null, state: null, primaryWorktreeId: null }),
  });
  const adapter = new InboxToolAdapter(
    store,
    new CollaborationActorResolver(harness.actors, harness.directory),
    sources,
    sourcePaths,
  );
  const scope = {
    orgId: ORG,
    agentId: 'agent-1',
    hostId: 'host-1',
    sourceIds: [],
    threadId: '',
  };
  return { store, adapter, scope };
}

describe('InboxToolAdapter', () => {
  test('list marks listed notifications delivered and keeps the item prefix', async () => {
    const { store, adapter, scope } = await setup();
    const result = await adapter.list(scope, { limit: 10 });
    expect(result.items.map((item) => item.id)).toEqual(['notification:notification-1']);
    expect(result.unread).toBe(1);
    expect(store.delivered).toEqual([['notification-1']]);
  });

  test('acknowledge accepts prefixed ids and marks them read', async () => {
    const { store, adapter, scope } = await setup();
    const result = await adapter.acknowledge(scope, ['notification:notification-1']);
    expect(result).toEqual({ acknowledged: 1 });
    expect(store.read).toEqual(['notification-1']);
  });

  test('marks shared org notices and skips them when acknowledged', async () => {
    const { store, adapter, scope } = await setup();
    store.seed({ id: 'notice-1', title: 'Org notice', recipientActorId: null });
    const listed = await adapter.list(scope, { limit: 10 });
    expect(listed.items.find((item) => item.id === 'notification:notification-1')?.shared).toBe(
      false,
    );
    expect(listed.items.find((item) => item.id === 'notification:notice-1')?.shared).toBe(true);
    const shared = await adapter.acknowledge(scope, ['notification:notice-1']);
    expect(shared).toEqual({ acknowledged: 0, skipped: 1 });
    const mixed = await adapter.acknowledge(scope, [
      'notification:notification-1',
      'notification:notice-1',
    ]);
    expect(mixed).toEqual({ acknowledged: 1, skipped: 1 });
  });

  test('summary uses the one count query result', async () => {
    const { adapter, scope } = await setup();
    await expect(adapter.summary(scope)).resolves.toEqual({
      unread: 2,
      assignments: 1,
      mentions: 1,
    });
  });
});
