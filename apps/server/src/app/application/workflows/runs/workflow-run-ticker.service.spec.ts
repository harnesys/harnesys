import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import type { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { WorkflowRunCoordinator } from './workflow-run-coordinator.ts';
import { WorkflowRunKicker } from './workflow-run-kicker.ts';
import {
  WORKFLOW_RUN_IDLE_MAX_INTERVAL_MS,
  WORKFLOW_RUN_TICK_INTERVAL_MS,
  WorkflowRunTickerService,
} from './workflow-run-ticker.service.ts';

class NullLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

describe('WorkflowRunTickerService', () => {
  test('skips overlapping tick() calls via re-entrancy guard', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let coordinatorCalls = 0;
    const orgs: OrgMachineStore = {
      list: () => [{ orgId: 'org-1', name: 'Org 1', description: '', role: 'relay' as const }],
    } as never;
    const coordinator: WorkflowRunCoordinator = {
      tickOrg: async () => {
        coordinatorCalls += 1;
        await gate;
        return 0;
      },
    } as never;
    const humanTasks: WorkflowHumanTaskService = {
      expireDue: async () => 0,
    } as never;
    const artifacts: WorkflowArtifactService = {
      sweepExpired: async () => 0,
    } as never;

    const ticker = new WorkflowRunTickerService(
      orgs,
      coordinator,
      humanTasks,
      artifacts,
      new NullLogger(),
    );

    const first = ticker.tick();
    const overlapping = ticker.tick();
    await overlapping;
    expect(coordinatorCalls).toBe(1);

    release();
    await first;

    await ticker.tick();
    expect(coordinatorCalls).toBe(2);
  });

  test('calls artifacts.sweepExpired() once per 60th tick regardless of org count', async () => {
    let sweepCalls = 0;
    let orgTicks = 0;
    const orgs: OrgMachineStore = {
      list: () => [
        { orgId: 'org-1', name: 'Org 1', description: '', role: 'relay' as const },
        { orgId: 'org-2', name: 'Org 2', description: '', role: 'relay' as const },
        { orgId: 'org-3', name: 'Org 3', description: '', role: 'relay' as const },
        { orgId: 'org-4', name: 'Org 4', description: '', role: 'relay' as const },
      ],
    } as never;
    const coordinator: WorkflowRunCoordinator = {
      tickOrg: async () => {
        orgTicks += 1;
        return 0;
      },
    } as never;
    const humanTasks: WorkflowHumanTaskService = {
      expireDue: async () => 0,
    } as never;
    const artifacts: WorkflowArtifactService = {
      sweepExpired: async () => {
        sweepCalls += 1;
        return 0;
      },
    } as never;

    const ticker = new WorkflowRunTickerService(
      orgs,
      coordinator,
      humanTasks,
      artifacts,
      new NullLogger(),
    );

    for (let i = 0; i < 60; i += 1) {
      await ticker.tick();
    }
    expect(orgTicks).toBe(240);
    expect(sweepCalls).toBe(1);
  });

  test('backs off exponentially while idle up to 30s and resets to 1s when work is found', async () => {
    let activeWork = 0;
    const orgs: OrgMachineStore = {
      list: () => [{ orgId: 'org-1', name: 'Org 1', description: '', role: 'relay' as const }],
    } as never;
    const coordinator: WorkflowRunCoordinator = {
      tickOrg: async () => activeWork,
    } as never;
    const humanTasks: WorkflowHumanTaskService = {
      expireDue: async () => 0,
    } as never;
    const artifacts: WorkflowArtifactService = {
      sweepExpired: async () => 0,
    } as never;

    const ticker = new WorkflowRunTickerService(
      orgs,
      coordinator,
      humanTasks,
      artifacts,
      new NullLogger(),
    );

    expect(ticker.currentIntervalMs()).toBe(WORKFLOW_RUN_TICK_INTERVAL_MS);
    await ticker.tick();
    expect(ticker.currentIntervalMs()).toBe(2_000);
    await ticker.tick();
    expect(ticker.currentIntervalMs()).toBe(4_000);
    await ticker.tick();
    expect(ticker.currentIntervalMs()).toBe(8_000);
    await ticker.tick();
    expect(ticker.currentIntervalMs()).toBe(16_000);
    await ticker.tick();
    expect(ticker.currentIntervalMs()).toBe(WORKFLOW_RUN_IDLE_MAX_INTERVAL_MS);
    await ticker.tick();
    expect(ticker.currentIntervalMs()).toBe(WORKFLOW_RUN_IDLE_MAX_INTERVAL_MS);

    // Finding active work immediately resets interval to 1s.
    activeWork = 1;
    await ticker.tick();
    expect(ticker.currentIntervalMs()).toBe(WORKFLOW_RUN_TICK_INTERVAL_MS);
  });

  test('wakes immediately on kick() and WorkflowRunKickPort.kick() while backed off', async () => {
    let tickCount = 0;
    const orgs: OrgMachineStore = {
      list: () => [{ orgId: 'org-1', name: 'Org 1', description: '', role: 'relay' as const }],
    } as never;
    const coordinator: WorkflowRunCoordinator = {
      tickOrg: async () => {
        tickCount += 1;
        return 0;
      },
    } as never;
    const humanTasks: WorkflowHumanTaskService = {
      expireDue: async () => 0,
    } as never;
    const artifacts: WorkflowArtifactService = {
      sweepExpired: async () => 0,
    } as never;
    const kicker = new WorkflowRunKicker();
    const kickedRuns: string[] = [];
    kicker.register((_orgId, runId) => {
      kickedRuns.push(runId);
    });

    const ticker = new WorkflowRunTickerService(
      orgs,
      coordinator,
      humanTasks,
      artifacts,
      new NullLogger(),
      kicker,
    );

    try {
      ticker.onModuleInit();
      await new Promise<void>((resolve) => setTimeout(resolve, 15));
      expect(tickCount).toBe(1);
      expect(ticker.currentIntervalMs()).toBe(2_000);

      // Direct kick() wakes immediately instead of waiting for backoff timer.
      ticker.kick();
      await new Promise<void>((resolve) => setTimeout(resolve, 15));
      expect(tickCount).toBe(2);

      // WorkflowRunKickPort.kick() also wakes the ticker and still forwards to coordinator handler.
      kicker.kick('org-1', 'run-wake');
      await new Promise<void>((resolve) => setTimeout(resolve, 15));
      await kicker.idle();
      expect(tickCount).toBe(3);
      expect(kickedRuns).toEqual(['run-wake']);
    } finally {
      ticker.onModuleDestroy();
    }
  });
});

describe('WorkflowRunCoordinator lease heartbeat abort', () => {
  test('aborts in-flight tick when renewLease returns false', async () => {
    const run: WorkflowRunRecord = {
      id: 'wf-run-1',
      orgId: 'org-1',
      definitionId: 'def-1',
      versionId: 'ver-1',
      currentAmendmentId: null,
      origin: 'api',
      originRef: {},
      initiator: null,
      status: 'running',
      outcome: null,
      verdict: null,
      inputs: {},
      outputs: null,
      budget: { onExhaustion: 'error' },
      usage: {
        usd: 0,
        tokens: 0,
        steps: 0,
        agentCalls: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      parentRunId: null,
      parentStepPath: null,
      idempotencyKey: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      leaseEpoch: 1,
      stopReason: null,
      errorCode: null,
      error: null,
      waitingReason: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      startedAt: null,
      settledAt: null,
      archivedAt: null,
    };

    let observedSignal: AbortSignal | undefined;
    let released = false;
    const coordinator = new WorkflowRunCoordinator(
      {
        runs: {
          find: async () => run,
          listRecoverable: async () => [run],
          claimLease: async () => ({ claimed: true, leaseEpoch: 2 }),
          renewLease: async () => false,
          releaseLease: async () => {
            released = true;
            return true;
          },
        } as never,
        steps: {
          listByRun: async () => [],
        } as never,
        humanTasks: {
          listByRun: async () => [],
        } as never,
        humanTaskService: {} as never,
        events: {
          record: async () => {},
          emitRun: () => {},
        } as never,
        settlement: {} as never,
        plans: {
          loadSpec: async () => ({
            spec: { version: 1, nodes: [], edges: [] },
            plan: { graph: { pathPrefix: 'root', startId: 'start', nodes: {} } },
          }),
        } as never,
        settings: {
          load: async () => ({}),
        } as never,
        graphRunner: {
          runGraph: async ({ session }: { session: { signal?: AbortSignal } }) => {
            observedSignal = session.signal;
            await new Promise(() => {});
            return { kind: 'pending' as const };
          },
        } as never,
        kicker: { kick: () => {} },
        clock: {
          nowMs: () => Date.now(),
          newId: () => 'id-1',
        },
        canceller: {} as never,
        leaseRenewMs: 10,
      },
      new NullLogger(),
    );

    const result = await coordinator.tickRun('org-1', run.id);
    expect(result?.id).toBe(run.id);
    expect(observedSignal?.aborted).toBe(true);
    expect(released).toBe(true);
  });
});
