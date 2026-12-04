import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { spawnFallback } from './spawn-fallback';

const SPAWN_ID = 'spawn-1';
const TASK = 'Audit the failing pipeline';

function spawned(spawnId = SPAWN_ID): SessionEvent {
  return {
    type: 'agent.spawned',
    agentId: 'agent-1',
    spawnId,
    taskInput: { messages: [{ content: TASK }] },
    seq: 3,
    threadSeq: 3,
  } as SessionEvent;
}

function report(spawnId: string, status: string): SessionEvent {
  return {
    type: 'user',
    text: [
      `<event kind="background" source="agent-1" code="${spawnId}" status="${status}">`,
      '<body>workspace validation failed</body>',
      '</event>',
    ].join('\n'),
    origin: 'background-agent',
    seq: 4,
    threadSeq: 4,
  } as SessionEvent;
}

describe('spawnFallback', () => {
  test('spawned event with a failed background report', () => {
    const result = spawnFallback([spawned(), report(SPAWN_ID, 'failed')], SPAWN_ID);

    expect(result?.event.type).toBe('agent.spawned');
    expect(result?.event.spawnId).toBe(SPAWN_ID);
    expect(result?.taskText).toBe(TASK);
    expect(result?.report).toEqual({ status: 'failed', body: 'workspace validation failed' });
  });

  test('spawned event without a report', () => {
    const result = spawnFallback([spawned()], SPAWN_ID);

    expect(result?.event.type).toBe('agent.spawned');
    expect(result?.taskText).toBe(TASK);
    expect(result?.report).toBeUndefined();
  });

  test('unknown spawn returns null', () => {
    expect(spawnFallback([spawned(), report(SPAWN_ID, 'failed')], 'spawn-missing')).toBeNull();
    expect(spawnFallback([], SPAWN_ID)).toBeNull();
  });

  test('non-background user text is ignored', () => {
    const issue: SessionEvent = {
      type: 'user',
      text: `<event kind="issue" code="${SPAWN_ID}" status="failed"><body>not a report</body></event>`,
      origin: 'background-agent',
      seq: 5,
      threadSeq: 5,
    } as SessionEvent;
    const plain: SessionEvent = {
      type: 'user',
      text: 'plain note',
      origin: 'human',
      seq: 6,
      threadSeq: 6,
    } as SessionEvent;

    const result = spawnFallback([spawned(), issue, plain], SPAWN_ID);

    expect(result?.event.type).toBe('agent.spawned');
    expect(result?.report).toBeUndefined();
  });
});
