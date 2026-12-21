import type {
  WorkflowBudget,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
  WorkflowSpec,
} from '@harnesys/contracts';
import {
  createRuntimeServices,
  type RuntimeHarnessOptions,
} from './workflow-runtime.harness-services.ts';

const ORG_ID = 'org-1';
const USER_ID = 'user-1';

export function createRuntimeHarness(options: RuntimeHarnessOptions = {}) {
  const services = createRuntimeServices(ORG_ID, USER_ID, options);
  const {
    actorRef,
    artifacts,
    clock,
    coordinator,
    definitions,
    eventRepo,
    humanTaskRepo,
    kicker,
    launcher,
    runs,
    steps,
  } = services;
  async function tick(advanceMs = 0): Promise<void> {
    if (advanceMs !== 0) {
      clock.advance(advanceMs);
    }
    const processed = await kicker.idle();
    if (processed === 0) {
      await coordinator.tickOrg(ORG_ID);
    }
    await kicker.idle();
  }
  async function driveUntil(
    predicate: () => Promise<boolean> | boolean,
    tickOptions: { maxTicks?: number; advanceMs?: number } = {},
  ): Promise<boolean> {
    const maxTicks = tickOptions.maxTicks ?? 30;
    for (let index = 0; index < maxTicks; index += 1) {
      if (await predicate()) {
        return true;
      }
      await tick(tickOptions.advanceMs ?? 0);
    }
    return await predicate();
  }
  return {
    ...services,
    tick,
    driveUntil,
    registerWorkflow(
      workflowId: string,
      spec: WorkflowSpec,
      options: { versionId?: string; active?: boolean; versionNumber?: number } = {},
    ) {
      return definitions.registerWorkflow({
        orgId: ORG_ID,
        workflowId,
        spec,
        ...options,
      });
    },
    async start(
      workflowId: string,
      inputs: Record<string, unknown> = {},
      startOptions: {
        idempotencyKey?: string;
        origin?: WorkflowRunOrigin;
        originRef?: WorkflowRunOriginRef;
        budget?: WorkflowBudget;
        versionId?: string;
        parentRunId?: string;
        parentStepPath?: string;
        confirm?: boolean;
      } = {},
    ) {
      return await launcher.launch({
        orgId: ORG_ID,
        workflowId,
        inputs,
        origin: startOptions.origin ?? 'api',
        ...(startOptions.originRef === undefined ? {} : { originRef: startOptions.originRef }),
        initiator: actorRef,
        ...(startOptions.idempotencyKey === undefined
          ? {}
          : { idempotencyKey: startOptions.idempotencyKey }),
        ...(startOptions.budget === undefined ? {} : { budget: startOptions.budget }),
        ...(startOptions.versionId === undefined ? {} : { versionId: startOptions.versionId }),
        ...(startOptions.parentRunId === undefined
          ? {}
          : { parentRunId: startOptions.parentRunId }),
        ...(startOptions.parentStepPath === undefined
          ? {}
          : { parentStepPath: startOptions.parentStepPath }),
        confirm: startOptions.confirm ?? true,
      });
    },
    async run(runId: string) {
      const record = await runs.find(ORG_ID, runId);
      if (record === undefined) {
        throw new Error(`run not found: ${runId}`);
      }
      return record;
    },
    async step(runId: string, pathKey: string) {
      const record = await steps.find(runId, pathKey);
      if (record === undefined) {
        throw new Error(`step not found: ${pathKey}`);
      }
      return record;
    },
    async runEvents(runId: string) {
      return await eventRepo.list(runId);
    },
    async tasks(runId: string) {
      return await humanTaskRepo.listByRun(ORG_ID, runId);
    },
    async artifactsOf(runId: string) {
      return await artifacts.listByRun(ORG_ID, runId);
    },
  };
}
export type RuntimeHarness = ReturnType<typeof createRuntimeHarness>;
