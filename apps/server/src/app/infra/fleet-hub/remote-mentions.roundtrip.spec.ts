import { describe, expect, test } from 'bun:test';
import { TaskEnvelopeSchema } from '@harnesys/contracts';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { buildRemoteEnvelope } from '../../application/fleet/issue-remote-run.use-case.ts';
import { memoryAgent } from '../../application/threads/agent.fakes.ts';
import { startPlacedForwarder } from './work-executor.forwarder.ts';

const THREAD_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '22222222-2222-4222-8222-222222222222';
const AGENT_ID = '33333333-3333-4333-8333-333333333333';
const USER_ACTOR = '44444444-4444-4444-8444-444444444444';
const AGENT_ACTOR = '55555555-5555-4555-8555-555555555555';
const CLIENT_EVENT_ID = '66666666-6666-4666-8666-666666666666';

function remoteInput() {
  const agent = memoryAgent({ id: AGENT_ID, name: 'Coder' });
  return {
    orgId: 'org-1',
    threadId: THREAD_ID,
    agent,
    nodeId: 'node-1',
    attribution: { via: 'direct' as const, startedByUserId: 'user-1' },
    text: 'handoff',
    mentionedActorIds: [USER_ACTOR, AGENT_ACTOR],
  };
}

describe('remote placement mention round trip', () => {
  test('remote envelope keeps mention ids and the placed run stores them', async () => {
    const input = remoteInput();
    const envelope = buildRemoteEnvelope({
      input,
      runId: RUN_ID,
      clientEventId: CLIENT_EVENT_ID,
      leaseEpoch: 1,
      expiresAt: '2026-12-04T00:00:00.000Z',
      relayLastSeq: 0,
      configRevision: 1,
      attachmentMetas: [],
    });
    expect(envelope.mentionedActorIds).toEqual([USER_ACTOR, AGENT_ACTOR]);
    expect(TaskEnvelopeSchema.parse(envelope).mentionedActorIds).toEqual([USER_ACTOR, AGENT_ACTOR]);

    const events = new InMemoryRunEventStore();
    const lifecycle = new InMemoryRunLifecycleStore(events);
    const handle = await startPlacedForwarder({
      input: {
        identity: {
          orgId: 'org-1',
          nodeId: 'node-1',
          nodeName: 'node',
          role: 'worker' as const,
          token: 'token',
          relayUrl: '',
          ticketKey: 'key',
        },
        envelope,
        sendFrame: () => {},
        persistEvents: () => {},
      },
      envelope,
      agentName: 'Coder',
      events,
      lifecycle,
      feed: { subscribe: async function* () {} } as never,
      sendFrame: () => {},
      active: { cancelled: false },
    });
    handle.stop();

    expect(events.events.get(RUN_ID)?.[0]).toMatchObject({
      type: 'user',
      text: 'handoff',
      mentionedActorIds: [USER_ACTOR, AGENT_ACTOR],
    });
  });

  test('old workers without the field still parse the envelope', () => {
    const legacy = {
      threadId: THREAD_ID,
      runId: RUN_ID,
      agentId: AGENT_ID,
      secretNames: [],
      varNames: [],
      leaseEpoch: 1,
      expiresAt: '2026-12-04T00:00:00.000Z',
      inputText: 'hello',
      configRevision: 1,
      attachments: [],
    };
    expect(TaskEnvelopeSchema.parse(legacy).mentionedActorIds).toBeUndefined();
  });
});
