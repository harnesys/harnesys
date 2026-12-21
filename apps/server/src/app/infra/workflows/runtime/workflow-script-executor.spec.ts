import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ManualClock } from '../../../application/workflows/runs/workflow-runtime.fakes.ts';
import type {
  WorkerScriptRunResult,
  WorkflowScriptShell,
} from '../../../domain/fleet/workflow-script-run.port.ts';
import { WorkflowScriptRunPort } from '../../../domain/fleet/workflow-script-run.port.ts';
import type {
  WorkflowScriptPlacement,
  WorkflowScriptRunInput,
} from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowScriptPlacementPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import { HybridWorkflowScriptExecutor } from './local-workflow-script.executor.ts';

class FakePlacement extends WorkflowScriptPlacementPort {
  placement: WorkflowScriptPlacement = { kind: 'local', cwd: tmpdir() };

  override async resolvePlacement(): Promise<WorkflowScriptPlacement> {
    return this.placement;
  }
}

class FakeRemoteRuns extends WorkflowScriptRunPort {
  started: Array<{ orgId: string; nodeId: string; scriptId: string }> = [];
  cancelled: Array<{ orgId: string; nodeId: string; scriptId: string }> = [];
  configuredResult: WorkerScriptRunResult | null = null;
  waitGate: Promise<WorkerScriptRunResult | null> | null = null;

  override async start(input: {
    orgId: string;
    nodeId: string;
    request: { scriptId: string };
  }): Promise<void> {
    this.started.push({
      orgId: input.orgId,
      nodeId: input.nodeId,
      scriptId: input.request.scriptId,
    });
  }
  override async cancel(input: { orgId: string; nodeId: string; scriptId: string }): Promise<void> {
    this.cancelled.push({ orgId: input.orgId, nodeId: input.nodeId, scriptId: input.scriptId });
  }
  override async record(): Promise<{ scriptId: string | null; accepted: number; lastSeq: number }> {
    return { scriptId: null, accepted: 0, lastSeq: 0 };
  }
  override async result(): Promise<WorkerScriptRunResult | null> {
    return this.configuredResult;
  }
  override async events(): Promise<never[]> {
    return [];
  }
  override async waitForResult(): Promise<WorkerScriptRunResult | null> {
    if (this.waitGate !== null) {
      return await this.waitGate;
    }
    return this.configuredResult;
  }
  override subscribe(): () => void {
    return () => {};
  }
}

function request(overrides: Partial<WorkflowScriptRunInput> = {}) {
  return {
    orgId: 'org-1',
    runId: 'run-1',
    stepPathKey: 'root/script:check',
    attempt: 1,
    cwd: tmpdir(),
    command: 'printf \'{"ok":true}\'',
    shell: 'bash' as WorkflowScriptShell,
    stdin: '{}',
    timeoutMs: 5_000,
    ...overrides,
  };
}

describe('HybridWorkflowScriptExecutor', () => {
  test('runs local harness and reports unavailable placement in preflight', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'workflow-script-'));
    try {
      const placement = new FakePlacement();
      const remote = new FakeRemoteRuns();
      const executor = new HybridWorkflowScriptExecutor(placement, remote, new ManualClock());
      placement.placement = { kind: 'local', cwd: dir };
      expect(
        await executor.preflight({
          orgId: 'org-1',
          runId: 'run-1',
          stepPathKey: 'root/script:check',
          cwd: dir,
        }),
      ).toEqual({ ok: true });
      const result = await executor.execute(request({ cwd: dir }));
      expect(result.status).toBe('ok');
      if (result.status === 'ok') {
        expect(JSON.parse(result.stdout)).toEqual({ ok: true });
        expect(result.exitCode).toBe(0);
      }
      placement.placement = {
        kind: 'unavailable',
        message: 'workspace unavailable',
        details: { code: 'workspace_unavailable' },
      };
      expect(
        await executor.preflight({
          orgId: 'org-1',
          runId: 'run-1',
          stepPathKey: 'root/script:check',
        }),
      ).toEqual({
        ok: false,
        message: 'workspace unavailable',
        details: { code: 'workspace_unavailable' },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('dispatches remote workspace runs through WorkflowScriptRunPort', async () => {
    const placement = new FakePlacement();
    placement.placement = { kind: 'remote', nodeId: 'node-1', cwd: '/work' };
    const remote = new FakeRemoteRuns();
    let scriptId = '';
    remote.configuredResult = {
      scriptId: 'ignored',
      exitCode: 0,
      stdout: '{"remote":true}',
      stderr: '',
      durationMs: 12,
      timedOut: false,
      aborted: false,
    };
    const executor = new HybridWorkflowScriptExecutor(placement, remote, new ManualClock());
    const outcome = await executor.execute(request());
    scriptId = remote.started[0]?.scriptId ?? '';
    expect(remote.started).toHaveLength(1);
    expect(remote.started[0]?.nodeId).toBe('node-1');
    expect(scriptId.length).toBeGreaterThan(0);
    expect(outcome).toMatchObject({
      status: 'ok',
      stdout: '{"remote":true}',
      exitCode: 0,
    });
  });
});
