import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { feedDrop, feedUpdate } from './feed-engine';
import {
  createSpawnFold,
  spawnProcess,
  spawnProcessOwned,
  spawnSettleFromReport,
  spawnSnapshot,
} from './feed-spawns';

function spawned(): SessionEvent {
  return {
    type: 'agent.spawned',
    agentId: 'agent-1',
    agentName: 'Worker',
    spawnId: 'spawn-1',
    taskInput: 'do work',
  };
}

function backgroundReport(
  spawnId: string,
  status: string,
  runId = 'run-report',
  seq = 1,
): SessionEvent {
  return {
    type: 'user',
    text: [
      `<event kind="background" source="Probe" code="${spawnId}" status="${status}">`,
      '<body>result</body>',
      '</event>',
    ].join('\n'),
    origin: 'background-agent',
    runId,
    seq,
  };
}

describe('delegated child thread markers', () => {
  test('show an active delegated subagent without adding a transcript run', () => {
    const threadId = 'delegate-feed-thread';
    feedDrop([threadId]);
    const spawned: SessionEvent = {
      type: 'agent.spawned',
      agentId: 'agent-child',
      agentName: 'Scout 2',
      spawnId: 'child-thread',
      taskInput: 'check ls',
      delegated: true,
      runId: 'parent-run',
      seq: 2,
    };
    const feed = feedUpdate(threadId, [spawned], {}, null);
    expect(feed.spawns).toMatchObject([
      {
        spawnId: 'child-thread',
        agentId: 'agent-child',
        agentName: 'Scout 2',
        status: 'running',
        delegated: true,
      },
    ]);
    expect(feed.runs).toEqual([]);
    const done = feedUpdate(
      threadId,
      [
        spawned,
        {
          type: 'agent.completed',
          agentId: 'agent-child',
          agentName: 'Scout 2',
          spawnId: 'child-thread',
          delegated: true,
          runId: 'parent-run',
          seq: 3,
        },
      ],
      {},
      null,
    );
    expect(done.spawns[0]?.status).toBe('done');
    feedDrop([threadId]);
  });

  test('settles a delegated spawn when completion is replayed before its spawn marker', () => {
    const fold = createSpawnFold();
    spawnProcess(
      fold,
      {
        type: 'agent.completed',
        agentId: 'agent-child',
        spawnId: 'child-thread',
        delegated: true,
        runId: 'parent-run',
        seq: 3,
      } as SessionEvent,
      undefined,
    );
    spawnProcess(
      fold,
      {
        type: 'agent.spawned',
        agentId: 'agent-child',
        agentName: 'Scout 2',
        spawnId: 'child-thread',
        taskInput: 'audit',
        delegated: true,
        runId: 'parent-run',
        seq: 2,
      } as SessionEvent,
      undefined,
    );
    expect(spawnSnapshot(fold)[0]?.status).toBe('done');
  });

  test('settles a delegated spawn from a report that identifies the thread in fields', () => {
    const fold = createSpawnFold();
    spawnProcess(
      fold,
      {
        type: 'agent.spawned',
        agentId: 'agent-child',
        spawnId: 'child-thread',
        delegated: true,
      } as SessionEvent,
      undefined,
    );
    const report = {
      type: 'user',
      text: [
        '<event kind="background" source="Scout 2" status="finished">',
        '<field label="Thread">child-thread</field>',
        '</event>',
      ].join('\n'),
      origin: 'background-agent',
      runId: 'run-report',
      seq: 4,
    } as SessionEvent;

    expect(spawnSettleFromReport(fold, report, undefined)).toBe(true);
    expect(spawnSnapshot(fold)[0]?.status).toBe('done');
  });
});

describe('spawn fold ownership', () => {
  test('settles an owned child on done and keeps the spawned agent name', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    spawnProcessOwned(fold, { type: 'done', text: 'ok', runId: 'spawn-1' }, 'spawn-1', undefined);
    const [spawn] = spawnSnapshot(fold);
    expect(spawn?.status).toBe('done');
    expect(spawn?.agentName).toBe('Worker');
  });

  test('a resumed child run returns to running after a failure', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    spawnProcess(
      fold,
      { type: 'run.failed', message: 'boom', runId: 'spawn-1' } as SessionEvent,
      undefined,
    );
    expect(spawnSnapshot(fold)[0]?.status).toBe('failed');
    spawnProcess(
      fold,
      { type: 'run.resumed', message: 'subagent retried by user', runId: 'spawn-1' },
      undefined,
    );
    expect(spawnSnapshot(fold)[0]?.status).toBe('running');
  });

  test('settles an owned child on error', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    spawnProcessOwned(
      fold,
      { type: 'error', code: 'cancelled', message: 'run cancelled', runId: 'spawn-1' },
      'spawn-1',
      undefined,
    );
    expect(spawnSnapshot(fold)[0]?.status).toBe('failed');
  });

  test('settles an owned child on raw lifecycle terminal events', () => {
    const completed = createSpawnFold();
    spawnProcess(completed, spawned(), undefined);
    spawnProcessOwned(completed, { type: 'run.completed', runId: 'spawn-1' }, 'spawn-1', undefined);
    expect(spawnSnapshot(completed)[0]?.status).toBe('done');

    const cancelled = createSpawnFold();
    spawnProcess(cancelled, spawned(), undefined);
    spawnProcessOwned(
      cancelled,
      { type: 'run.cancelled', reason: 'run cancelled', runId: 'spawn-1' },
      'spawn-1',
      undefined,
    );
    expect(spawnSnapshot(cancelled)[0]?.status).toBe('failed');
  });
});

describe('spawn preview from usage blocks', () => {
  test('history-only usage block sets the preview', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    spawnProcessOwned(
      fold,
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'child answer',
        runId: 'spawn-1',
      } as SessionEvent,
      'spawn-1',
      undefined,
    );
    expect(spawnSnapshot(fold)[0]?.preview).toBe('child answer');
  });

  test('a live delta prefix is extended without duplicating text', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    spawnProcessOwned(
      fold,
      { type: 'text-delta', text: 'child ', id: 'slot-1', runId: 'spawn-1' } as SessionEvent,
      'spawn-1',
      undefined,
    );
    spawnProcessOwned(
      fold,
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'child answer',
        runId: 'spawn-1',
      } as SessionEvent,
      'spawn-1',
      undefined,
    );
    expect(spawnSnapshot(fold)[0]?.preview).toBe('child answer');
  });
});

describe('spawn settle from background report', () => {
  test('settles a running spawn to failed on a failed report', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    const report = backgroundReport('spawn-1', 'failed', 'run-report', 7);

    expect(spawnSettleFromReport(fold, report, { 'run-report:7': 42 })).toBe(true);
    const [spawn] = spawnSnapshot(fold);
    expect(spawn?.status).toBe('failed');
    expect(spawn?.lastSeenAt).toBe(42);
  });

  test('settles a stopped report to failed', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);

    expect(spawnSettleFromReport(fold, backgroundReport('spawn-1', 'stopped'), undefined)).toBe(
      true,
    );
    expect(spawnSnapshot(fold)[0]?.status).toBe('failed');
  });

  test('settles a running spawn to done on a finished report', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);

    expect(spawnSettleFromReport(fold, backgroundReport('spawn-1', 'finished'), undefined)).toBe(
      true,
    );
    expect(spawnSnapshot(fold)[0]?.status).toBe('done');
  });

  test('ignores user text that is not a background report', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    const plain: SessionEvent = { type: 'user', text: 'hello there' };

    expect(spawnSettleFromReport(fold, plain, undefined)).toBe(false);
    expect(spawnSnapshot(fold)[0]?.status).toBe('running');
  });

  test('ignores a report for an unknown spawn', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);

    expect(
      spawnSettleFromReport(fold, backgroundReport('spawn-unknown', 'failed'), undefined),
    ).toBe(false);
    expect(spawnSnapshot(fold)).toHaveLength(1);
    expect(spawnSnapshot(fold)[0]?.status).toBe('running');
  });

  test('leaves an already-done spawn unchanged', () => {
    const fold = createSpawnFold();
    spawnProcess(fold, spawned(), undefined);
    spawnSettleFromReport(fold, backgroundReport('spawn-1', 'finished'), undefined);

    expect(spawnSettleFromReport(fold, backgroundReport('spawn-1', 'failed'), undefined)).toBe(
      false,
    );
    expect(spawnSnapshot(fold)[0]?.status).toBe('done');
  });
});
