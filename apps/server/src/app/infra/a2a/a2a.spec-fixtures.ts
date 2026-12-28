import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent } from 'harnesys';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import type { A2AExecutor, A2ASendRunResult } from './executor.ts';
import type { A2ATaskRecord } from './task-store.ts';
import type { A2ARequestAuth } from './token-verifier.ts';

export const TEST_NOW = '2026-01-01T00:00:00.000Z';

export function tempLayout(): {
  layout: HostFsLayoutAdapter;
  root: string;
  cleanup: () => void;
} {
  const root = mkdtempSync(join(tmpdir(), 'harnesys-a2a-'));
  const layout = new HostFsLayoutAdapter({ harnesys: { home: root } } as never);
  return {
    layout,
    root,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export function taskRecord(overrides: Partial<A2ATaskRecord> = {}): A2ATaskRecord {
  return {
    id: 'task-1',
    orgId: 'org-1',
    agentId: 'agent-1',
    threadId: 'thread-1',
    runId: 'run-1',
    contextId: 'ctx-1',
    state: 'TASK_STATE_SUBMITTED',
    statusMessage: null,
    artifacts: [],
    history: [],
    responseText: '',
    pendingAskId: null,
    pushConfigs: [],
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    ...overrides,
  };
}

export function completedEvents(text: string): SessionEvent[] {
  return [
    { type: 'run.started', attempt: 1 },
    { type: 'text-delta', text },
    { type: 'run.completed', text },
  ];
}

export const TEST_AUTH: A2ARequestAuth = {
  token: {
    id: 'tok-1',
    orgId: 'org-1',
    agentId: 'agent-1',
    subjectUserId: 'user-1',
    label: null,
    capabilities: ['desk.read', 'desk.write'],
    createdAt: TEST_NOW,
    expiresAt: null,
    revokedAt: null,
  },
  orgId: 'org-1',
  agentId: 'agent-1',
  principal: {
    kind: 'user',
    userId: 'user-1',
    orgId: 'org-1',
    capabilities: ['desk.read', 'desk.write'],
    isHostAdmin: false,
  },
};

export class FakeBackend {
  readonly calls = {
    getAgent: 0,
    createThread: 0,
    sendRun: 0,
    answerRun: 0,
    streamRun: 0,
    cancelRun: 0,
  };
  threadsCreated = 0;
  runCounter = 0;
  nextEvents: SessionEvent[][] = [];
  canceledRunIds: string[] = [];
  sentTexts: string[] = [];
  answeredAskIds: string[] = [];
  answerPayloads: unknown[] = [];
  lastFromSeq: number | undefined;
  answerError: Error | null = null;
  sendResult: A2ASendRunResult | null = null;
  executor: A2AExecutor | null = null;

  async getAgent() {
    this.calls.getAgent += 1;
    return {
      name: 'Researcher',
      role: 'Research agent',
      instructions: 'Answer questions with citations.',
      skills: ['research', 'summarize'],
    };
  }

  async createThread() {
    this.calls.createThread += 1;
    this.threadsCreated += 1;
    return { id: `thread-${this.threadsCreated}` };
  }

  async sendRun(input: { text: string }): Promise<A2ASendRunResult> {
    this.calls.sendRun += 1;
    this.sentTexts.push(input.text);
    if (this.sendResult !== null) {
      const result = this.sendResult;
      this.sendResult = null;
      return result;
    }
    this.runCounter += 1;
    return { kind: 'run', runId: `run-${this.runCounter}`, status: 'queued' };
  }

  async answerRun(input: {
    runId: string;
    taskId: string;
    askId: string;
    payload: unknown;
  }): Promise<{ fromSeq: number }> {
    this.calls.answerRun += 1;
    if (this.answerError !== null) {
      const error = this.answerError;
      this.answerError = null;
      throw error;
    }
    this.answeredAskIds.push(input.askId);
    this.answerPayloads.push(input.payload);
    return { fromSeq: 0 };
  }

  async streamRun(input?: { fromSeq?: number }): Promise<AsyncIterable<SessionEvent>> {
    this.calls.streamRun += 1;
    this.lastFromSeq = input?.fromSeq;
    const events = this.nextEvents.shift() ?? [];
    return (async function* () {
      for (const event of events) {
        yield event;
      }
    })();
  }

  async cancelRun(input: { runId: string }): Promise<void> {
    this.calls.cancelRun += 1;
    this.canceledRunIds.push(input.runId);
  }
}
