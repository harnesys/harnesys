import { Injectable, Logger } from '@harnesys/brix';
import {
  AGENT_SANDBOX_POLICY_CONFIG_KEY,
  optionalSandboxPolicy,
  type RunEnvironment,
  RunEnvironmentSchema,
} from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { OrgConfigRevisionPort } from '../../domain/fleet/org-config-revision.port.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import {
  decidePendingReconcile,
  type PendingPlacement,
  sortPendingPlacements,
} from '../../domain/fleet/pending-placement.ts';
import type { PlacementResult } from '../../domain/fleet/placement.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { resolveRunPlacement, toPlacementEvent } from '../threads/resolve-run-placement.ts';
import { PlacePendingRunUseCase } from './place-pending-run.use-case.ts';

export interface ReschedulePlacementQueueInput {
  orgId: string;
  profileId?: string;
}

@Injectable()
export class ReschedulePlacementQueueUseCase {
  private readonly log: Logger;
  private readonly inflight = new Set<string>();
  private readonly dirty = new Set<string>();

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly pending: PendingPlacementPort,
    private readonly agents: AgentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly materializations: SourceMaterializationPort,
    private readonly sources: SourceRegistryPort,
    private readonly hub: FleetHubPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly revisions: OrgConfigRevisionPort,
    private readonly executor: LocalExecutorPort,
    private readonly placePending: PlacePendingRunUseCase,
    logger: Logger,
  ) {
    this.log = logger.child('placement-queue');
  }

  async reconcileAll(): Promise<void> {
    for (const entry of this.orgs.list()) {
      if (entry.role !== 'relay') {
        continue;
      }
      await this.execute({ orgId: entry.orgId });
    }
  }

  async execute(input: ReschedulePlacementQueueInput): Promise<void> {
    const key = `${input.orgId}:${input.profileId ?? '*'}`;
    if (this.inflight.has(key)) {
      this.dirty.add(key);
      return;
    }
    this.inflight.add(key);
    try {
      await this.run(input);
      while (this.dirty.delete(key)) {
        await this.run(input);
      }
    } finally {
      this.dirty.delete(key);
      this.inflight.delete(key);
    }
  }

  private async run(input: ReschedulePlacementQueueInput): Promise<void> {
    const nowIso = new Date().toISOString();
    const nowMs = Date.parse(nowIso);
    const rows = input.profileId
      ? await this.pending.listByProfile(input.orgId, input.profileId)
      : await this.pending.listByOrg(input.orgId);
    const ordered = sortPendingPlacements(rows, nowMs);
    const claimedNodes = new Set<string>();
    for (const row of ordered) {
      try {
        const handled = await this.handleOne(input.orgId, row, nowIso, claimedNodes);
        if (handled === 'placed') {
          // continue — other profiles/runs may still place on different nodes
        }
      } catch (err) {
        this.log.warn(
          {
            orgId: input.orgId,
            runId: row.runId,
            err: err instanceof Error ? err.message : String(err),
          },
          'placement reschedule failed',
        );
      }
    }
  }

  private async handleOne(
    orgId: string,
    row: PendingPlacement,
    nowIso: string,
    claimedNodes: Set<string>,
  ): Promise<'placed' | 'waiting' | 'removed'> {
    const lifecycle = await this.executor.lifecycle(orgId);
    const record = await lifecycle.get(row.runId);
    const claim = await this.claims.findByRun(orgId, row.runId);
    const hasCommand = claim
      ? (await this.commands.list(orgId, claim.nodeId)).some(
          (item) => item.command.type === 'RUN_PLACE' && item.command.envelope.runId === row.runId,
        )
      : false;
    const action = decidePendingReconcile({
      runStatus: record?.status ?? null,
      pending: row,
      claim,
      hasCommand,
      nowIso,
    });
    if (action.kind === 'delete') {
      if (row.expiresAt !== null && row.expiresAt <= nowIso && record?.status === 'waiting') {
        await lifecycle.transition(row.runId, record.leaseEpoch, {
          from: 'waiting',
          to: 'failed',
          events: [{ type: 'run.failed', message: 'miss_stale' }],
        });
      }
      await this.pending.remove(orgId, row.runId);
      return 'removed';
    }
    if (action.kind === 'reenqueue' && claim) {
      const decision = await this.resolve(orgId, row);
      if (decision.kind !== 'selected' || decision.nodeId !== action.nodeId) {
        return this.keepWaiting(orgId, row, decision);
      }
      await this.placePending.execute({
        orgId,
        pending: row,
        decision,
        leaseEpoch: action.leaseEpoch,
      });
      claimedNodes.add(decision.nodeId);
      return 'placed';
    }
    if (action.kind === 'noop') {
      return 'waiting';
    }
    const decision = await this.resolve(orgId, row);
    if (decision.kind === 'unavailable') {
      return this.keepWaiting(orgId, row, decision);
    }
    if (claimedNodes.has(decision.nodeId)) {
      return 'waiting';
    }
    const placed = await this.placePending.execute({ orgId, pending: row, decision });
    if (placed === 'placed') {
      claimedNodes.add(decision.nodeId);
      return 'placed';
    }
    return 'waiting';
  }

  private async resolve(orgId: string, row: PendingPlacement): Promise<PlacementResult> {
    const agent = await this.agents.findById(orgId, row.payload.agentId);
    if (!agent) {
      return {
        kind: 'unavailable',
        request: {
          runId: row.runId,
          profileId: row.profileId,
          profileSource: row.payload.profileSource ?? 'organization',
          requiredSources: [],
        },
        candidates: [],
        reason: 'agent missing for pending placement',
      };
    }
    const environment = this.environmentOf(row);
    const worktreeHostId = await this.worktreeHostIdOf(orgId, row);
    return await resolveRunPlacement({
      orgId,
      runId: row.runId,
      agentProfileId: agent.executionProfileId,
      issueRuleProfileId: row.payload.issueRuleProfileId,
      agentSandboxPolicy: optionalSandboxPolicy(agent.config[AGENT_SANDBOX_POLICY_CONFIG_KEY]),
      ...(environment !== undefined ? { environment } : { worktreeHostId }),
      profiles: this.profiles,
      hub: this.hub,
      claims: this.claims,
      worktrees: this.worktrees,
      materializations: this.materializations,
      sources: this.sources,
    });
  }

  private environmentOf(row: PendingPlacement): RunEnvironment | undefined {
    const json = row.environmentJson;
    if (json === null || json === undefined) {
      return undefined;
    }
    try {
      const parsed = RunEnvironmentSchema.safeParse(JSON.parse(json));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  private async worktreeHostIdOf(orgId: string, row: PendingPlacement): Promise<string | null> {
    const worktreeId = row.payload.worktreeId;
    if (worktreeId) {
      const bound = await this.worktrees.findById(orgId, worktreeId);
      if (bound?.hostId) {
        return bound.hostId;
      }
    }
    return row.payload.worktreeHostId ?? null;
  }

  private async keepWaiting(
    orgId: string,
    row: PendingPlacement,
    decision: PlacementResult,
  ): Promise<'waiting'> {
    const reason =
      decision.kind === 'unavailable' ? decision.reason : `selected ${decision.nodeId} deferred`;
    const candidatesJson = JSON.stringify(decision.candidates);
    const currentRevision = await this.revisions.get(orgId);
    const revision = currentRevision?.revision ?? row.configRevision;
    if (reason !== row.lastReason || candidatesJson !== row.lastCandidatesJson) {
      const events = await this.executor.events(orgId);
      const worktreeHostId = await this.worktreeHostIdOf(orgId, row);
      await events.appendForThread(row.threadId, row.runId, [
        toPlacementEvent(decision, {
          ...(row.payload.worktreeId ? { worktreeId: row.payload.worktreeId } : {}),
          ...(worktreeHostId ? { worktreeHostId } : {}),
        }),
      ]);
    }
    await this.pending.updateReason(orgId, row.runId, {
      lastReason: reason,
      attempt: row.attempt + 1,
      configRevision: revision,
      lastCandidatesJson: candidatesJson,
    });
    return 'waiting';
  }
}
