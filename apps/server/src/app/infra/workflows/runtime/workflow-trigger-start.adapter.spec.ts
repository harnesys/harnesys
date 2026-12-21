import { describe, expect, test } from 'bun:test';
import type { WorkflowRunOriginRef } from '@harnesys/contracts';
import type {
  WorkflowTriggerOrigin,
  WorkflowTriggerStartInput,
} from '../../../application/addons/triggers/workflow-target.ts';
import { agentState } from '../../../application/workflows/runs/workflow-runtime.fakes.ts';
import {
  createRuntimeHarness,
  type RuntimeHarness,
} from '../../../application/workflows/runs/workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from '../../../application/workflows/runs/workflow-spec.fixtures.ts';
import type {
  ActorKind,
  ActorRecord,
  ActorUnitMembershipRecord,
  AgentOwnerLink,
} from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { WorkflowTriggerStartAdapter } from './workflow-trigger-start.adapter.ts';

class FakeActorDirectory extends ActorDirectoryPort {
  constructor(private readonly actor: ActorRecord) {
    super();
  }

  override async findById(orgId: string, actorId: string): Promise<ActorRecord | null> {
    return orgId === this.actor.orgId && actorId === this.actor.id ? this.actor : null;
  }

  override async findByRef(
    orgId: string,
    kind: ActorKind,
    refId: string,
  ): Promise<ActorRecord | null> {
    return orgId === this.actor.orgId && kind === this.actor.kind && refId === this.actor.refId
      ? this.actor
      : null;
  }

  override async list(): Promise<ActorRecord[]> {
    return [this.actor];
  }

  override async listAll(): Promise<ActorRecord[]> {
    return [this.actor];
  }

  override async listUnitsByActorIds(): Promise<ActorUnitMembershipRecord[]> {
    return [];
  }

  override async listAgentOwners(): Promise<AgentOwnerLink[]> {
    return [];
  }

  override async create(): Promise<ActorRecord> {
    return this.actor;
  }

  override async update(): Promise<ActorRecord | null> {
    return null;
  }

  override async markSeen(): Promise<void> {}
}

function setupConfirmationRequiredWorkflow(): {
  h: RuntimeHarness;
  adapter: WorkflowTriggerStartAdapter;
} {
  const h = createRuntimeHarness();
  h.agents.add(h.orgId, AGENT_ID, 'Worker');
  h.agentSteps.onStart = (request) =>
    agentState('completed', {
      threadId: `thread-${request.workflowRunId}`,
      runId: `run-${request.workflowRunId}`,
      output: { ok: true },
    });
  h.registerWorkflow(
    WORKFLOW_ID,
    makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        { id: 'work', type: 'agent', agentId: AGENT_ID, prompt: 'do work' },
        endNode(),
      ],
      edges: [edge('start', 'work'), edge('work', 'end')],
    }),
  );
  const adapter = new WorkflowTriggerStartAdapter(
    h.definitions,
    h.launcher,
    new FakeActorDirectory(h.actor),
  );
  return { h, adapter };
}

function triggerInput(h: RuntimeHarness, origin: WorkflowTriggerOrigin): WorkflowTriggerStartInput {
  let addonId = 'platform';
  let triggerId = 'subscription';
  if (origin === 'schedule') {
    addonId = 'harnesys.scheduler';
    triggerId = 'scheduler.cron';
  } else if (origin === 'webhook') {
    addonId = 'harnesys.webhook';
    triggerId = 'webhook.http';
  }
  const triggerKind = `${addonId}.${triggerId}`;
  let originRef: WorkflowRunOriginRef = { triggerKind, fireId: 'inst:rk-1' };
  if (origin === 'schedule') {
    originRef = { ...originRef, scheduleId: 'inst' };
  } else if (origin === 'webhook') {
    originRef = { ...originRef, webhookId: 'inst' };
  }
  return {
    orgId: h.orgId,
    workflowId: WORKFLOW_ID,
    inputs: {},
    origin,
    originRef,
    idempotencyKey: `trigger-fire:inst:${origin}`,
    actorUserId: h.userId,
    trigger: {
      addonId,
      triggerId,
      instanceId: 'inst',
      label: origin,
      runKey: `rk-${origin}`,
      firedAt: '2026-01-01T00:00:00.000Z',
    },
  };
}

describe('WorkflowTriggerStartAdapter', () => {
  test('trusted trigger origins start confirmation-required workflows and keep idempotency', async () => {
    for (const origin of ['schedule', 'webhook', 'event'] as const) {
      const { h, adapter } = setupConfirmationRequiredWorkflow();
      await expect(h.start(WORKFLOW_ID, {}, { origin, confirm: false })).rejects.toMatchObject({
        errorCode: 'confirmation_required',
        status: 409,
      });
      const input = triggerInput(h, origin);
      const first = await adapter.start(input);
      const replay = await adapter.start(input);
      expect(replay.runId).toBe(first.runId);
      const run = await h.run(first.runId);
      expect(run.origin).toBe(origin);
      expect(run.originRef).toEqual(input.originRef);
      expect(run.initiator?.id).toBe(h.actor.id);
      expect(run.status).toBe('queued');
      await h.driveUntil(async () => (await h.run(first.runId)).status === 'completed');
      expect((await h.run(first.runId)).status).toBe('completed');
    }
  });

  test('trusted trigger origins still enforce workflowsEnabled=false', async () => {
    const { h, adapter } = setupConfirmationRequiredWorkflow();
    h.settings.set({ workflowsEnabled: false });
    await expect(adapter.start(triggerInput(h, 'schedule'))).rejects.toMatchObject({
      errorCode: 'policy_denied',
      status: 403,
    });
  });
});
