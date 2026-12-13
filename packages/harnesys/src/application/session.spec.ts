import { describe, expect, test } from 'bun:test';
import { InMemoryRunEventStore } from '../adapters/in-memory-run-event-store.ts';
import { InMemoryRunLifecycleStore } from '../adapters/in-memory-run-lifecycle-store.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { RunEventFeed } from './run-event-feed.ts';
import { createSession, type RuntimeContext } from './session.ts';

const AGENT: AgentDefinition = {
  id: 'agent-1',
  name: 'Builder',
  prompts: {},
  graph: { nodes: {}, edges: [] },
};

const FEED: RunEventFeed = {
  subscribe: () => (async function* () {})(),
  publish: () => {},
};

function context(): RuntimeContext {
  const store = new InMemoryRunEventStore();
  return {
    models: [],
    toolRegistry: new Map(),
    packRegistrations: [],
    toolMessages: 'ordered',
    agents: { resolve: (id: string) => (id === AGENT.id ? AGENT : undefined) },
    lifecycle: new InMemoryRunLifecycleStore(store),
    events: store,
    feed: FEED,
    instanceId: 'instance-1',
  };
}

describe('SessionHandle.send run identity', () => {
  test('creates the run with the caller-supplied run id', async () => {
    const ctx = context();
    const session = createSession(AGENT, {}, ctx);

    const accepted = await session.send('hello', { runId: 'run-fixed' });

    expect(accepted.runId).toBe('run-fixed');
    expect(await ctx.lifecycle.get('run-fixed')).toMatchObject({ runId: 'run-fixed' });
  });

  test('mints a new uuid only when the caller supplies none', async () => {
    const ctx = context();
    const first = await createSession(AGENT, {}, ctx).send('hello');
    const second = await createSession(AGENT, {}, ctx).send('again');

    expect(first.runId).not.toBe('run-fixed');
    expect(first.runId.length).toBeGreaterThan(0);
    expect(second.runId).not.toBe(first.runId);
  });
});
