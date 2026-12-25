import { beforeEach, describe, expect, test } from 'bun:test';
import { CreateFeedUseCase } from '../../../application/feeds/create-feed.use-case.ts';
import {
  ALICE,
  MemoryFeedStore,
  ORG,
  RecordingNotifier,
} from '../../../application/feeds/feeds.use-case.fakes.ts';
import { feedBody, ruleWith } from '../../../application/feeds/feeds.use-case.fixtures.ts';
import { ListFeedsUseCase } from '../../../application/feeds/list-feeds.use-case.ts';
import { PublishFeedEntryUseCase } from '../../../application/feeds/publish-feed-entry.use-case.ts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { OrgFeedsPackPort } from './org-feeds.pack.port.ts';

const CREATED_AT = '2026-01-01T00:00:00.000Z';

const AGENT_ACTOR: ActorRecord = {
  id: 'actor-agent-1',
  orgId: ORG,
  kind: 'agent',
  refId: 'agent-1',
  displayName: 'Agent One',
  handle: null,
  avatar: null,
  color: null,
  status: 'active',
  listed: true,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
};

let store: MemoryFeedStore;
let notifier: RecordingNotifier;
let createFeed: CreateFeedUseCase;
let port: OrgFeedsPackPort;
let actorResult: ActorRecord | null;
let actorCalls: Array<{ orgId: string; agentId: string }>;
let orgFeedId: string;
let personalFeedId: string;

beforeEach(async () => {
  store = new MemoryFeedStore();
  notifier = new RecordingNotifier();
  createFeed = new CreateFeedUseCase(store, notifier);
  actorResult = AGENT_ACTOR;
  actorCalls = [];
  port = new OrgFeedsPackPort({
    listFeeds: new ListFeedsUseCase(store),
    publishEntry: new PublishFeedEntryUseCase(store, notifier),
    actors: {
      ensureAgentActor: async (orgId, agentId) => {
        actorCalls.push({ orgId, agentId });
        return actorResult !== null && actorResult.refId === agentId ? actorResult : null;
      },
    },
    uploadAttachment: {
      execute: async () => {
        throw new Error('attachments are not used in this spec');
      },
    },
    workflowArtifacts: {
      readContent: async () => {
        throw new Error('workflow artifacts are not used in this spec');
      },
    },
  });
  const shared = await createFeed.execute({
    orgId: ORG,
    actorId: ALICE,
    canWrite: true,
    canManageShared: true,
    body: feedBody('org', ruleWith({ eventTypes: ['agent.post'] }), 'Agent reports'),
  });
  const personal = await createFeed.execute({
    orgId: ORG,
    actorId: AGENT_ACTOR.id,
    canWrite: true,
    canManageShared: false,
    body: feedBody('personal', ruleWith({ eventTypes: ['agent.post'] }), 'My reports'),
  });
  orgFeedId = shared.id;
  personalFeedId = personal.id;
});

describe('OrgFeedsPackPort', () => {
  test('listFeeds resolves the agent actor and returns shared org feeds only', async () => {
    const result = await port.listFeeds({ orgId: ORG, agentId: 'agent-1' });
    expect(actorCalls).toEqual([{ orgId: ORG, agentId: 'agent-1' }]);
    expect(result).toEqual({
      items: [
        {
          id: orgFeedId,
          name: 'Agent reports',
          description: '',
          visibility: 'org',
        },
      ],
    });
    expect(result.items.map((feed) => feed.id)).not.toContain(personalFeedId);
  });

  test('post without feedIds publishes agent.post for rule matching and builds actor scope', async () => {
    notifier.events.length = 0;
    const result = await port.post({
      orgId: ORG,
      agentId: 'agent-1',
      threadId: 'thread-1',
      title: 'Daily report',
      body: 'Summary',
      blocks: [{ type: 'status', label: 'Green', tone: 'success' }],
      severity: 'success',
      tags: ['ops'],
    });
    expect(result.created).toBe(true);
    expect(result.deliveredFeedIds).toEqual([orgFeedId, personalFeedId]);
    expect(result.deliveredFeedCount).toBe(2);
    const entry = await store.findEntry(ORG, result.entryId);
    expect(entry).toMatchObject({
      eventType: 'agent.post',
      title: 'Daily report',
      body: 'Summary',
      severity: 'success',
      actorId: AGENT_ACTOR.id,
      actorKind: 'agent',
      actorLabel: 'Agent One',
      facets: { agentId: 'agent-1', tags: ['ops'] },
      refs: { threadId: 'thread-1' },
    });
    expect(notifier.events).toMatchObject([
      {
        orgId: ORG,
        reason: 'entry-created',
        feedId: orgFeedId,
        entry: { id: result.entryId, eventType: 'agent.post' },
      },
      {
        orgId: ORG,
        reason: 'entry-created',
        feedId: personalFeedId,
        audienceActorIds: [AGENT_ACTOR.id],
        entry: { id: result.entryId, eventType: 'agent.post' },
      },
    ]);
  });

  test('post with feedIds targets only validated shared org feeds', async () => {
    const result = await port.post({
      orgId: ORG,
      agentId: 'agent-1',
      agentName: 'Custom Label',
      threadId: '_',
      title: 'Targeted',
      feedIds: [orgFeedId],
    });
    expect(result.deliveredFeedIds).toEqual([orgFeedId]);
    expect(result.deliveredFeedCount).toBe(1);
    const entry = await store.findEntry(ORG, result.entryId);
    expect(entry).toMatchObject({
      actorLabel: 'Custom Label',
      refs: { threadId: null },
    });
  });

  test('post rejects unknown or personal feedIds', async () => {
    await expect(
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Nope',
        feedIds: [personalFeedId],
      }),
    ).rejects.toThrow(/unknown shared org feed ids/);
    await expect(
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Nope',
        feedIds: ['missing'],
      }),
    ).rejects.toThrow(/unknown shared org feed ids: missing/);
    await expect(
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Nope',
        feedIds: [],
      }),
    ).rejects.toThrow(/must contain at least one shared org feed id/);
    expect(store.entries.size).toBe(0);
  });

  test('post validates blocks and title with schema paths', async () => {
    await expect(
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Bad block',
        blocks: [{ type: 'status', label: '', tone: 'success' }],
      }),
    ).rejects.toThrow(/blocks\.0\.label/);
    await expect(
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Bad block',
        blocks: [{ type: 'bogus' }],
      }),
    ).rejects.toThrow(/blocks\.0/);
    await expect(
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: '   ',
      }),
    ).rejects.toThrow(/title/);
    expect(store.entries.size).toBe(0);
  });

  test('missing agent scope or actor fails with clear errors', async () => {
    await expect(port.listFeeds({ orgId: ORG, agentId: '_' })).rejects.toThrow(
      /feeds needs an agent run scope/,
    );
    await expect(port.listFeeds({ orgId: ORG, agentId: '' })).rejects.toThrow(
      /feeds needs an agent run scope/,
    );
    expect(actorCalls).toEqual([]);
    actorResult = null;
    await expect(
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Note',
      }),
    ).rejects.toThrow(/feeds needs an active agent actor for agent agent-1/);
  });
});
