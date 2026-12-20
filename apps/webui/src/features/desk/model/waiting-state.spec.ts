import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { isHiddenWorkflowThread, isWaiting } from './waiting-state.ts';

const PARENT_RUN = 'parent-run';
const CHILD_RUN = 'child-run';

function ask(runId?: string): SessionEvent {
  return { type: 'ask', askId: 'ask-1', schema: {}, source: 'permission', runId };
}

function waitStarted(runId?: string): SessionEvent {
  return { type: 'wait.started', askId: 'wait-1', mode: 'gate', source: 'wait', runId };
}

function done(runId?: string): SessionEvent {
  return { type: 'done', runId };
}

function answer(runId?: string): SessionEvent {
  return { type: 'hitl.answer', interruptId: 'ask-1', runId };
}

function resumed(runId?: string): SessionEvent {
  return { type: 'wait.resumed', nodeId: 'node-1', timedOut: false, source: 'respond', runId };
}

describe('isWaiting', () => {
  test('parent ask stays waiting when a child run finishes after it', () => {
    expect(isWaiting([ask(PARENT_RUN), done(CHILD_RUN)])).toBe(true);
  });

  test('parent ask stops waiting when its own run finishes after it', () => {
    expect(isWaiting([ask(PARENT_RUN), done(PARENT_RUN)])).toBe(false);
  });

  test('parent ask stays waiting when a child answers after it', () => {
    expect(isWaiting([ask(PARENT_RUN), answer(CHILD_RUN)])).toBe(true);
  });

  test('parent ask stops waiting when its own run resumes after it', () => {
    expect(isWaiting([ask(PARENT_RUN), resumed(PARENT_RUN)])).toBe(false);
  });

  test('wait.started stays waiting when a child run finishes after it', () => {
    expect(isWaiting([waitStarted(PARENT_RUN), done(CHILD_RUN)])).toBe(true);
  });

  test('wait.started stops waiting when its own run finishes after it', () => {
    expect(isWaiting([waitStarted(PARENT_RUN), done(PARENT_RUN)])).toBe(false);
  });

  test('a closing event without a run id still closes everything after it', () => {
    expect(isWaiting([ask(PARENT_RUN), done()])).toBe(false);
  });
});

describe('hidden workflow threads', () => {
  test('detects hidden workflow threads', () => {
    expect(isHiddenWorkflowThread({ kind: 'workflow' })).toBe(true);
    expect(isHiddenWorkflowThread({ kind: 'chat' })).toBe(false);
    expect(isHiddenWorkflowThread({ kind: 'issue' })).toBe(false);
  });
});
