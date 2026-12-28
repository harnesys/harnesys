import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { MemoryActorStore, NullActorLogger } from '../actors/actor-directory.fixture.ts';
import { InMemoryTriggers } from '../addons/addons.fakes.ts';
import { MemoryAgents, memoryAgent } from '../threads/agent.fakes.ts';
import { MemoryThreadMembers, MemoryThreads, memoryThread } from '../threads/thread.fakes.ts';
import { ThreadAudienceResolver } from '../threads/thread-audience.resolver.ts';
import { ThreadAutomationService } from '../threads/thread-automation.service.ts';
import { stubThreadBroadcastNotifier } from '../threads/thread-broadcast.fakes.ts';
import { ThreadDepartureService } from '../threads/thread-departure.service.ts';
import { AgentDeletionService } from './agent-deletion.service.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function actorOf(id: string, refId: string): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind: 'agent',
    refId,
    displayName: refId,
    handle: refId,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('AgentDeletionService automation teardown', () => {
  test('pauses and stops automations in own threads and surviving group threads after tx commit', async () => {
    const agents = new MemoryAgents();
    agents.seed(memoryAgent({ id: 'agent-1' }));
    agents.seed(memoryAgent({ id: 'agent-2' }));
    const actors = new MemoryActorStore();
    actors.rows.set(`${ORG}:agent:agent-1`, actorOf('actor-1', 'agent-1'));
    actors.rows.set(`${ORG}:agent:agent-2`, actorOf('actor-2', 'agent-2'));
    const threads = new MemoryThreads();
    const members = new MemoryThreadMembers();
    const triggers = new InMemoryTriggers();

    const base = {
      orgId: ORG,
      addonId: 'harnesys.webhook',
      triggerId: 'webhook.http',
      configJson: '{}',
      instructions: '',
      enabled: true,
      once: false,
      archivedAt: null,
      archivedFromEnabled: true,
      createdByUserId: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    await triggers.create({
      ...base,
      id: 'trig-own',
      label: 'own',
      targetJson: JSON.stringify({ kind: 'thread', threadId: 'chat-1', agentId: 'agent-1' }),
    });
    await triggers.create({
      ...base,
      id: 'trig-group-deleted',
      label: 'group-deleted',
      targetJson: JSON.stringify({ kind: 'thread', threadId: 'group-1', agentId: 'agent-1' }),
    });
    await triggers.create({
      ...base,
      id: 'trig-group-survivor',
      label: 'group-survivor',
      targetJson: JSON.stringify({ kind: 'thread', threadId: 'group-1', agentId: 'agent-2' }),
    });

    const events: string[] = [];
    const transactions: OrgTransactionPort = {
      async runInTransaction(_orgId, work) {
        events.push('tx:begin');
        const result = await work();
        events.push('tx:commit');
        return result;
      },
      afterCommit() {},
    };

    const threadAutomations = new ThreadAutomationService(
      triggers,
      { publish: () => {} } as never,
      {
        stop: async (instanceId: string, _orgId: string, _addonId: string, reason: string) => {
          events.push(`runtime.stop:${instanceId}:${reason}`);
        },
      } as never,
      {
        cancelInstance: (_orgId: string, instanceId: string) => {
          events.push(`scriptJobs.cancel:${instanceId}`);
        },
      } as never,
    );

    const lifecycle = {
      get: async () => null,
      listActiveByAgent: async () => [],
      listActiveByThreads: async () => [],
      childrenByParent: async () => [],
    };

    const service = new AgentDeletionService(
      agents,
      actors,
      members,
      threads,
      { removeActor: async () => 1 } as never,
      transactions,
      { departActor: async () => ({ actorId: 'actor-1', issueIds: [] }) } as never,
      new ThreadDepartureService(
        threads,
        members,
        actors,
        new ThreadAudienceResolver(threads, members, new NullActorLogger()),
        stubThreadBroadcastNotifier(),
      ),
      threadAutomations,
      { lifecycle: async () => lifecycle, cancel: async () => ({ ok: true }) } as never,
    );

    threads.seed(
      memoryThread({ id: 'group-1', orgId: ORG, kind: 'group', autoReplyAgentId: 'agent-1' }),
    );
    await members.ensure({
      orgId: ORG,
      threadId: 'group-1',
      actorId: 'actor-1',
      role: 'member',
      joinedAt: NOW,
    });
    await members.ensure({
      orgId: ORG,
      threadId: 'group-1',
      actorId: 'actor-2',
      role: 'member',
      joinedAt: NOW,
    });
    threads.seed(memoryThread({ id: 'chat-1', orgId: ORG, kind: 'chat' }));
    await members.ensure({
      orgId: ORG,
      threadId: 'chat-1',
      actorId: 'actor-1',
      role: 'member',
      joinedAt: NOW,
    });

    await service.delete({ orgId: ORG, agentId: 'agent-1', activeRuns: 'cancel' });

    expect((await triggers.find(ORG, 'trig-own'))?.enabled).toBe(false);
    expect((await triggers.find(ORG, 'trig-group-deleted'))?.enabled).toBe(false);
    expect((await triggers.find(ORG, 'trig-group-survivor'))?.enabled).toBe(true);

    const commitIndex = events.indexOf('tx:commit');
    expect(commitIndex).toBeGreaterThan(0);
    const postCommit = events.slice(commitIndex + 1);
    expect(postCommit).toContain('scriptJobs.cancel:trig-own');
    expect(postCommit).toContain('runtime.stop:trig-own:paused');
    expect(postCommit).toContain('scriptJobs.cancel:trig-group-deleted');
    expect(postCommit).toContain('runtime.stop:trig-group-deleted:paused');
    expect(events.slice(0, commitIndex)).toEqual(['tx:begin']);
  });
});
