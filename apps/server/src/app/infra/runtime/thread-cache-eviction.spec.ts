import { describe, expect, test } from 'bun:test';
import type { BackgroundSpawnHandle, RunRecord } from 'harnesys';
import {
  createThreadCacheEvictor,
  evictThreadCachesIfIdle,
  type ThreadCacheEvictionDeps,
} from './thread-cache-eviction.ts';

function recordOf(threadId: string): RunRecord {
  return {
    runId: `run-${threadId}`,
    threadId,
    status: 'running',
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function backgroundOf(threadId: string): BackgroundSpawnHandle {
  return {
    runId: `bg-${threadId}`,
    threadId,
    spawnId: 'spawn-1',
    agentId: 'agent-1',
    status: 'running',
    lastActivityAt: 0,
  };
}

function setup() {
  const threadSessions = new Map([
    ['idle:agent-1', { state: {} as never }],
    ['active:agent-1', { state: {} as never }],
    ['busy-bg:agent-1', { state: {} as never }],
    ['queued:agent-1', { state: {} as never }],
  ]);
  const targetCache = new Map([
    ['idle:agent-1', { agentId: 'agent-1', pathsAllow: [], cwd: '/idle' }],
    ['active:agent-1', { agentId: 'agent-1', pathsAllow: [], cwd: '/active' }],
    ['busy-bg:agent-1', { agentId: 'agent-1', pathsAllow: [], cwd: '/bg' }],
    ['queued:agent-1', { agentId: 'agent-1', pathsAllow: [], cwd: '/queued' }],
  ]);
  const sessionRequested = new Map([
    ['idle', ['skill-a']],
    ['active', ['skill-b']],
    ['busy-bg', ['skill-c']],
    ['queued', ['skill-q']],
  ]);
  const sessionRequestedModes = new Map([
    ['idle', 'mode-a'],
    ['active', 'mode-b'],
    ['busy-bg', 'mode-c'],
    ['queued', 'mode-q'],
  ]);
  let activeThread: string | null = 'active';
  const deps: ThreadCacheEvictionDeps = {
    threadSessions,
    targetCache,
    sessionRequested,
    sessionRequestedModes,
    lifecycle: {
      activeByThread: async (threadId) => (activeThread === threadId ? recordOf(threadId) : null),
    },
    engine: {
      backgroundListByThread: (threadId) =>
        threadId === 'busy-bg' ? [backgroundOf(threadId)] : [],
    },
    pendingReports: { count: () => 0 },
  };
  const queued = new Map([['queued', 1]]);
  deps.queuedCount = async (threadId) => queued.get(threadId) ?? 0;
  return {
    deps,
    queued,
    threadSessions,
    targetCache,
    sessionRequested,
    sessionRequestedModes,
    setActiveThread: (threadId: string | null) => {
      activeThread = threadId;
    },
  };
}

describe('thread cache eviction', () => {
  test('evicts idle thread caches after completion while active and background threads stay', async () => {
    const { deps, threadSessions, targetCache, sessionRequested, sessionRequestedModes } = setup();

    expect(await evictThreadCachesIfIdle(deps, 'idle')).toBe(true);
    expect([...threadSessions.keys()]).not.toContain('idle:agent-1');
    expect([...targetCache.keys()]).not.toContain('idle:agent-1');
    expect(sessionRequested.has('idle')).toBe(false);
    expect(sessionRequestedModes.has('idle')).toBe(false);

    expect(await evictThreadCachesIfIdle(deps, 'active')).toBe(false);
    expect([...threadSessions.keys()]).toContain('active:agent-1');
    expect([...targetCache.keys()]).toContain('active:agent-1');
    expect(sessionRequested.has('active')).toBe(true);

    expect(await evictThreadCachesIfIdle(deps, 'busy-bg')).toBe(false);
    expect([...threadSessions.keys()]).toContain('busy-bg:agent-1');
  });

  test('a queued message protects thread caches and modes until it starts the next run', async () => {
    const { deps, queued, threadSessions, targetCache, sessionRequested, sessionRequestedModes } =
      setup();
    expect(await evictThreadCachesIfIdle(deps, 'queued')).toBe(false);
    expect([...threadSessions.keys()]).toContain('queued:agent-1');
    expect([...targetCache.keys()]).toContain('queued:agent-1');
    expect(sessionRequested.has('queued')).toBe(true);
    expect(sessionRequestedModes.get('queued')).toBe('mode-q');

    queued.set('queued', 0);
    expect(await evictThreadCachesIfIdle(deps, 'queued')).toBe(true);
    expect([...threadSessions.keys()]).not.toContain('queued:agent-1');
    expect(sessionRequestedModes.has('queued')).toBe(false);
  });

  test('scheduled eviction waits for the active run and clears on sweep once it settles', async () => {
    const { deps, threadSessions, targetCache, setActiveThread } = setup();
    const evictor = createThreadCacheEvictor(deps);
    evictor.schedule('active');
    await Promise.resolve();
    await Promise.resolve();
    expect([...threadSessions.keys()]).toContain('active:agent-1');

    setActiveThread(null);
    evictor.sweep();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...threadSessions.keys()]).not.toContain('active:agent-1');
    expect([...targetCache.keys()]).not.toContain('active:agent-1');
  });
});
