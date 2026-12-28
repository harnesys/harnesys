import { describe, expect, test } from 'bun:test';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import {
  WORKFLOW_SCRIPT_EVENT_TYPE,
  workflowScriptRunIdOf,
} from '../../domain/fleet/workflow-script-run.port.ts';
import { WorkflowScriptRunHubAdapter } from './workflow-script-run.adapter.ts';

class FakeHub extends FleetHubPort {
  commands: Array<{ orgId: string; nodeId: string; command: WorkerCommand }> = [];
  async routeCommand(orgId: string, nodeId: string, command: WorkerCommand): Promise<void> {
    this.commands.push({ orgId, nodeId, command });
  }
  listPresence(): Promise<never[]> {
    return Promise.resolve([]);
  }
  notePing() {
    return Promise.resolve(null);
  }
  async sweepOffline(): Promise<void> {}
  start(): void {}
  stop(): void {}
  attachPeer(): string {
    return 'conn';
  }
  detachPeer(): void {}
  hasPeer(): boolean {
    return false;
  }
  peerNodeIds(): string[] {
    return [];
  }
  broadcastToOrg(): number {
    return 0;
  }
  sendToPeer(): boolean {
    return false;
  }
  requestHttpProxy(): Promise<never> {
    throw new Error('not used');
  }
  resolveProxyResult(): boolean {
    return false;
  }
}

function scriptEvent(scriptId: string, seq: number, phase: string, extra: object = {}) {
  return {
    type: WORKFLOW_SCRIPT_EVENT_TYPE,
    scriptId,
    seq,
    phase,
    at: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

describe('WorkflowScriptRunHubAdapter', () => {
  test('dispatches and cancels WORK_SCRIPT_RUN commands', async () => {
    const hub = new FakeHub();
    const adapter = new WorkflowScriptRunHubAdapter(hub);
    await adapter.start({
      orgId: 'org-1',
      nodeId: 'node-1',
      request: { scriptId: 's1', command: 'echo hi', cwd: '/tmp' },
    });
    await adapter.cancel({ orgId: 'org-1', nodeId: 'node-1', scriptId: 's1', reason: 'stop' });
    expect(hub.commands.map((row) => row.command.type)).toEqual([
      'WORK_SCRIPT_RUN',
      'WORK_SCRIPT_CANCEL',
    ]);
    expect(hub.commands[0]?.command).toMatchObject({
      scriptId: 's1',
      command: 'echo hi',
      cwd: '/tmp',
    });
  });

  test('records streamed events and resolves waiters with the terminal receipt', async () => {
    const adapter = new WorkflowScriptRunHubAdapter(new FakeHub());
    const seen: string[] = [];
    const off = adapter.subscribe(({ event }) => seen.push(event.phase));
    const waiting = adapter.waitForResult('org-1', 's2', { timeoutMs: 1000 });
    const result = {
      scriptId: 's2',
      exitCode: 0,
      stdout: 'ok',
      stderr: '',
      durationMs: 12,
      timedOut: false,
      aborted: false,
    };
    const recorded = await adapter.record({
      orgId: 'org-1',
      nodeId: 'node-1',
      events: [scriptEvent('s2', 1, 'started'), scriptEvent('s2', 2, 'completed', { result })],
    });
    expect(recorded).toEqual({ scriptId: 's2', accepted: 2, lastSeq: 2 });
    expect(seen).toEqual(['started', 'completed']);
    expect(await waiting).toEqual(result);
    expect((await adapter.events('org-1', 's2')).map((event) => event.phase)).toEqual([
      'started',
      'completed',
    ]);
    off();
    expect(workflowScriptRunIdOf('s2')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
