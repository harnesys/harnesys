import { describe, expect, test } from 'bun:test';
import {
  type PendingRunEvent,
  PendingRunEventPort,
} from '../../domain/fleet/pending-run-event.port.ts';
import {
  parseWorkflowScriptEventPayload,
  WORKFLOW_SCRIPT_EVENT_TYPE,
  type WorkerScriptRunResult,
  workflowScriptRunIdOf,
} from '../../domain/fleet/workflow-script-run.port.ts';
import { WorkerScriptRunRegistry } from './worker-script-runner.ts';

class MemoryPending extends PendingRunEventPort {
  rows: PendingRunEvent[] = [];
  async insert(_orgId: string, event: PendingRunEvent): Promise<void> {
    if (!this.rows.some((r) => r.runId === event.runId && r.seq === event.seq)) {
      this.rows.push(event);
    }
  }
  async listPending(): Promise<PendingRunEvent[]> {
    return this.rows;
  }
  async claimForDelivery(): Promise<PendingRunEvent[]> {
    return this.rows;
  }
  async ackThrough(): Promise<number> {
    return 0;
  }
  async listAllPending(): Promise<PendingRunEvent[]> {
    return this.rows;
  }
  async deleteRun(): Promise<void> {}
}

describe('WorkerScriptRunRegistry', () => {
  test('runs a shell command, streams events and persists pending receipts', async () => {
    const pending = new MemoryPending();
    const registry = new WorkerScriptRunRegistry(pending);
    const frames: string[] = [];
    await registry.run(
      {
        type: 'WORK_SCRIPT_RUN',
        scriptId: 'script-echo',
        command: 'echo hello-script',
        cwd: process.cwd(),
        shell: 'sh',
        timeoutMs: 5000,
      },
      { orgId: 'org-1', nodeId: 'node-1', sendFrame: (payload) => frames.push(payload) },
    );
    const events = pending.rows.map((row) =>
      parseWorkflowScriptEventPayload(JSON.parse(row.payloadJson)),
    );
    expect(events.every((event) => event?.type === WORKFLOW_SCRIPT_EVENT_TYPE)).toBe(true);
    const completed = events.find((event) => event?.phase === 'completed');
    const result = completed?.result as WorkerScriptRunResult | undefined;
    expect(result?.exitCode).toBe(0);
    expect(result?.stdout).toContain('hello-script');
    expect(result?.timedOut).toBe(false);
    expect(result?.aborted).toBe(false);
    expect(frames.length).toBeGreaterThanOrEqual(3);
    const frame = JSON.parse(frames[0] ?? '{}') as Record<string, unknown>;
    expect(frame.kind).toBe('RUN_EVENT');
    expect(frame.runId).toBe(workflowScriptRunIdOf('script-echo'));
  });

  test('cancel aborts an in-flight script and reports aborted', async () => {
    const pending = new MemoryPending();
    const registry = new WorkerScriptRunRegistry(pending);
    const run = registry.run(
      {
        type: 'WORK_SCRIPT_RUN',
        scriptId: 'script-sleep',
        command: 'sleep 5',
        cwd: process.cwd(),
        shell: 'sh',
        timeoutMs: 5000,
      },
      { orgId: 'org-1', nodeId: 'node-1', sendFrame: () => {} },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(registry.cancel('org-1', 'script-sleep', 'test cancel')).toBe(true);
    await run;
    const events = pending.rows.map((row) =>
      parseWorkflowScriptEventPayload(JSON.parse(row.payloadJson)),
    );
    const result = events.find((event) => event?.phase === 'completed')?.result;
    expect(result?.aborted).toBe(true);
  });
});
