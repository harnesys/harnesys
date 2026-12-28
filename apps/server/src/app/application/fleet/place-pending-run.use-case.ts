import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import {
  type RunEnvironment,
  RunEnvironmentSchema,
  type TaskEnvelope,
  type TaskEnvelopeAttachment,
} from '@harnesys/contracts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeSnapshotAckPort } from '../../domain/fleet/node-snapshot-ack.port.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import {
  legacyWorkspaceFieldsOf,
  type PendingPlacement,
} from '../../domain/fleet/pending-placement.ts';
import type { PlacementResult } from '../../domain/fleet/placement.ts';
import { WORK_CLAIM_LEASE_SEC } from '../../domain/fleet/work-claim.constants.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { modeShellSpecOf } from '../../domain/mode-presets/preset-shell-merge.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { toPlacementEvent } from '../threads/resolve-run-placement.ts';
import { runModeOf } from '../threads/thread.helpers.ts';
import { AdmitRunCapacityUseCase } from './admit-run-capacity.use-case.ts';
import { BuildOrgExecutionSnapshotUseCase } from './build-org-execution-snapshot.use-case.ts';

const PLACEMENT_CLAIM_TTL_MS = 15 * 60_000;

export interface PlacePendingRunInput {
  orgId: string;
  pending: PendingPlacement;
  decision: Extract<PlacementResult, { kind: 'selected' }>;
  leaseEpoch?: number;
}

@Injectable()
export class PlacePendingRunUseCase {
  constructor(
    private readonly executor: LocalExecutorPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly events: FleetEventsPort,
    private readonly pending: PendingPlacementPort,
    private readonly admit: AdmitRunCapacityUseCase,
    private readonly buildSnapshot: BuildOrgExecutionSnapshotUseCase,
    private readonly snapshotAcks: NodeSnapshotAckPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly modes: ModePresetRegistryPort,
  ) {}

  async execute(input: PlacePendingRunInput): Promise<'placed' | 'skipped'> {
    const owner = randomUUID();
    const now = new Date();
    const claimExpiresAt = new Date(now.getTime() + PLACEMENT_CLAIM_TTL_MS).toISOString();
    const claimed = await this.pending.claim(
      input.orgId,
      input.pending.runId,
      owner,
      now.toISOString(),
      claimExpiresAt,
    );
    if (!claimed) {
      return 'skipped';
    }
    try {
      const result = await this.placeClaimed(input, owner);
      if (result === 'skipped') {
        await this.pending.release(input.orgId, input.pending.runId, owner);
      }
      return result;
    } catch (error) {
      await this.pending.release(input.orgId, input.pending.runId, owner);
      throw error;
    }
  }

  private async placeClaimed(
    input: PlacePendingRunInput,
    owner: string,
  ): Promise<'placed' | 'skipped'> {
    const lifecycle = await this.executor.lifecycle(input.orgId);
    const record = await lifecycle.get(input.pending.runId);
    if (record?.status !== 'waiting') {
      await this.pending.removeClaimed(input.orgId, input.pending.runId, owner);
      return 'skipped';
    }
    const agent = await this.resolveAgent(input);
    const capacity = await this.admit.execute({
      orgId: input.orgId,
      runId: input.pending.runId,
      agent,
      trigger: input.pending.trigger,
    });
    if (capacity.kind === 'queued') {
      await this.pending.updateReason(input.orgId, input.pending.runId, {
        lastReason: capacity.reason,
        attempt: input.pending.attempt,
        configRevision: input.pending.configRevision,
        lastCandidatesJson: input.pending.lastCandidatesJson,
      });
      return 'skipped';
    }
    const runEvents = await this.executor.events(input.orgId);
    await runEvents.appendForThread(input.pending.threadId, input.pending.runId, [
      toPlacementEvent(input.decision),
    ]);
    if (input.decision.nodeId === this.machineConfig.get().id) {
      return this.placeLocally(input, owner);
    }
    const snapshot = await this.buildSnapshot.execute(input.orgId);
    if (!(await this.ensureRemoteReady(input, snapshot.revision))) {
      return 'skipped';
    }
    return this.placeRemotely(input, owner, agent, snapshot.revision);
  }

  private async resolveAgent(input: PlacePendingRunInput) {
    const agentId = input.pending.payload.agentId;
    const agent = await this.agents.findById(input.orgId, agentId);
    if (!agent) {
      throw new ThreadValidationException('agent not found for pending placement');
    }
    return agent;
  }

  private async placeLocally(
    input: PlacePendingRunInput,
    owner: string,
  ): Promise<'placed' | 'skipped'> {
    if (!(await this.pending.removeClaimed(input.orgId, input.pending.runId, owner))) {
      return 'skipped';
    }
    await this.executor.retry(input.orgId, input.pending.runId);
    this.events.emit(input.orgId);
    return 'placed';
  }

  private async ensureRemoteReady(input: PlacePendingRunInput, revision: number): Promise<boolean> {
    if (await this.snapshotAcks.isReadyForRevision(input.orgId, input.decision.nodeId, revision)) {
      return true;
    }
    if (this.hub.hasPeer(input.orgId, input.decision.nodeId)) {
      await this.buildSnapshot.pushToNode(input.orgId, input.decision.nodeId);
    }
    return false;
  }

  private async placeRemotely(
    input: PlacePendingRunInput,
    owner: string,
    agent: AgentRecord,
    configRevision: number,
  ): Promise<'placed' | 'skipped'> {
    const existingClaim = await this.claims.findByRun(input.orgId, input.pending.runId);
    const leaseEpoch = input.leaseEpoch ?? (existingClaim ? existingClaim.leaseEpoch + 1 : 1);
    const expiresAt = new Date(Date.now() + WORK_CLAIM_LEASE_SEC * 1000).toISOString();
    const claim = await this.claims.grant({
      orgId: input.orgId,
      runId: input.pending.runId,
      nodeId: input.decision.nodeId,
      leaseEpoch,
      leaseUntil: expiresAt,
      token: randomUUID(),
    });
    if (!claim) {
      return 'skipped';
    }
    const after = await (await this.executor.lifecycle(input.orgId)).get(input.pending.runId);
    const envelope = await this.buildEnvelope({
      input,
      agentId: agent.id,
      secretNames: agent.secretNames,
      leaseEpoch,
      expiresAt,
      relayLastSeq: after?.lastSeq ?? 0,
      configRevision,
    });
    const command = { type: 'RUN_PLACE' as const, envelope };
    await this.commands.enqueue(input.orgId, input.decision.nodeId, command);
    await this.hub.routeCommand(input.orgId, input.decision.nodeId, command);
    await this.pending.removeClaimed(input.orgId, input.pending.runId, owner);
    this.events.emit(input.orgId);
    return 'placed';
  }

  private async buildEnvelope(args: {
    input: PlacePendingRunInput;
    agentId: string;
    secretNames: string[];
    leaseEpoch: number;
    expiresAt: string;
    relayLastSeq: number;
    configRevision: number;
  }): Promise<TaskEnvelope> {
    const { input, agentId, secretNames, leaseEpoch, expiresAt, relayLastSeq, configRevision } =
      args;
    const attachments: TaskEnvelopeAttachment[] = input.pending.payload.attachmentMetas ?? [];
    const isolation = input.decision.request.isolation;
    const environment = environmentOf(input.pending.environmentJson);
    const legacy = legacyWorkspaceFieldsOf(environment);
    const sourceId = legacy.sourceId ?? input.pending.payload.sourceId;
    const worktreeId = legacy.worktreeId ?? input.pending.payload.worktreeId;
    const thread = await this.threads.findById(input.orgId, input.pending.threadId);
    const modeShellSpec = await modeShellSpecOf(
      this.modes,
      input.orgId,
      input.pending.payload.mode ?? (thread ? runModeOf(thread) : undefined),
    );
    return {
      threadId: input.pending.threadId,
      runId: input.pending.runId,
      agentId,
      secretNames,
      varNames: [],
      leaseEpoch,
      expiresAt,
      inputText: input.pending.payload.text,
      ...(input.pending.payload.clientEventId
        ? { clientEventId: input.pending.payload.clientEventId }
        : {}),
      relayLastSeq,
      configRevision,
      attachments,
      attribution: input.pending.payload.attribution,
      ...(input.pending.payload.mode ? { mode: input.pending.payload.mode } : {}),
      ...(modeShellSpec ? { modeShellSpec } : {}),
      ...(environment ? { environment } : {}),
      ...(legacy.directory ? { directory: legacy.directory } : {}),
      ...(sourceId ? { sourceId } : {}),
      ...(worktreeId ? { worktreeId } : {}),
      ...(input.pending.payload.skills?.length ? { skills: input.pending.payload.skills } : {}),
      ...(isolation?.mode === 'container' ? { isolation } : {}),
    };
  }
}

function environmentOf(json: string | null | undefined): RunEnvironment | undefined {
  if (!json) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  const result = RunEnvironmentSchema.safeParse(parsed);
  return result.success ? result.data : undefined;
}
