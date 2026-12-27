import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { pendingHitl } from './pending-hitl.ts';

const PARENT_RUN = 'parent-run';
const CHILD_RUN = 'child-run';

type AskEvent = Extract<SessionEvent, { type: 'ask' }>;

function parentAsk(): AskEvent {
  return {
    type: 'ask',
    askId: 'ask-parent',
    schema: {},
    source: 'permission',
    runId: PARENT_RUN,
  };
}

function childAsk(): AskEvent {
  return {
    type: 'ask',
    askId: 'ask-child',
    schema: {},
    source: 'permission',
    runId: CHILD_RUN,
  };
}

function spawn(): SessionEvent {
  return {
    type: 'agent.spawned',
    agentId: 'agent-child',
    spawnId: CHILD_RUN,
    runId: PARENT_RUN,
  };
}

function done(runId?: string): SessionEvent {
  return { type: 'done', runId };
}

function answer(runId?: string): SessionEvent {
  return { type: 'hitl.answer', interruptId: 'ask', runId };
}

describe('pendingHitl', () => {
  test('keeps the parent ask when a child run finishes after it', () => {
    expect(pendingHitl([parentAsk(), done(CHILD_RUN)])).toEqual(parentAsk());
  });

  test('closes the ask when its own run finishes after it', () => {
    expect(pendingHitl([parentAsk(), done(PARENT_RUN)])).toBeNull();
  });

  test('keeps the parent ask when a child run answers after it', () => {
    expect(pendingHitl([parentAsk(), answer(CHILD_RUN)])).toEqual(parentAsk());
  });

  test('closes the ask when its own run answers after it', () => {
    expect(pendingHitl([parentAsk(), answer(PARENT_RUN)])).toBeNull();
  });

  test('skips a child ask even after the child finishes', () => {
    expect(pendingHitl([spawn(), childAsk(), done(CHILD_RUN)])).toBeNull();
  });

  test('a closing event without a run id still closes everything after it', () => {
    expect(pendingHitl([parentAsk(), done()])).toBeNull();
  });

  test('keeps budget metadata for the Continue extension control', () => {
    const ask: AskEvent = {
      ...parentAsk(),
      source: 'budget',
      prompt: 'Step budget of 10 reached',
      budget: { kind: 'steps', limit: 10, used: 10, defaultExtend: 5 },
    };
    expect(pendingHitl([ask])).toEqual(ask);
  });
});
