import { Injectable, Logger } from '@harnesys/brix';
import type { OrgNodeIdentity, TaskEnvelope } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import { InboxToolPort } from 'harnesys';
import { OrgExecutionReplicaPort } from '../../domain/fleet/org-execution-replica.port.ts';
import { KnowledgeSearchPort } from '../../domain/knowledge/knowledge-search.port.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { SourceSkillsPort } from '../../domain/skills/source-skills.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { registerOrgTeardownHook } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { OrgDirectoryPort } from '../runtime/packs/org-directory.port.ts';
import {
  isPlacementExpired,
  PlacedRunSessions,
  type PlacementPermit,
} from './placed-run-placements.ts';
import {
  deletePlacedRunRecord,
  readPlacedRunRecord,
  writePlacedRunRecord,
} from './placed-run-record.ts';
import { rejectPlacedRun } from './reject-placed-run.ts';
import { RelayIssueTrackerPort } from './relay-issue-tracker.port.ts';
import {
  createSnapshotAgentRegistry,
  createSnapshotFileRules,
  createSnapshotModelPort,
  createSnapshotOrgSettings,
  createSnapshotProviderPort,
  createSnapshotSourceLocation,
  createSnapshotSourceRegistry,
} from './snapshot-registry.ts';
import { resumePlacedRun } from './work-executor.resume.ts';
import { executePlacedRun, type PlaceRunInput, type WorkExecutorDeps } from './work-executor.ts';
import { notifyWorkerRunFailed } from './work-executor.util.ts';
import {
  deliverApprovalResume,
  type PlacedApprovalResumeCommand,
} from './worker-approval-resume.ts';
import {
  type PlacedResumeAskCommand,
  type ResumeAskContext,
  toPlacedResume,
} from './worker-ask-resume.ts';

function settlementOf(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

@Injectable()
export class WorkerWorkExecutor {
  private readonly log: Logger;
  private readonly sessions = new PlacedRunSessions();

  constructor(
    private readonly replica: OrgExecutionReplicaPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly layout: HostFsLayoutPort,
    private readonly persistence: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly containers: WorkspaceContainerPort,
    private readonly knowledgeSearch: KnowledgeSearchPort,
    private readonly knowledgeStore: KnowledgeStorePort,
    private readonly plugins: PluginRuntimePort,
    private readonly sourceSkills: SourceSkillsPort,
    private readonly modelGateFactory: ModelGateFactoryPort,
    private readonly directory: OrgDirectoryPort,
    private readonly inbox: InboxToolPort,
    private readonly toolchain: ToolchainPort,
    logger: Logger,
  ) {
    this.log = logger.child('worker-work-executor');
    registerOrgTeardownHook(layout, {
      drain: (orgId) => this.sessions.cancelOrg(orgId),
    });
  }

  place(input: PlaceRunInput): Promise<void> {
    return this.sessions.runStart(input.envelope.runId, () => this.placeLocked(input));
  }

  private async placeLocked(input: PlaceRunInput): Promise<void> {
    const runId = input.envelope.runId;
    if (isPlacementExpired(input.envelope)) {
      this.log.warn(
        { orgId: input.identity.orgId, runId, expiresAt: input.envelope.expiresAt },
        'expired RUN_PLACE ignored',
      );
      return;
    }
    const start = this.sessions.startPlacement(
      runId,
      input.identity.orgId,
      input.envelope.leaseEpoch,
    );
    if (start.kind === 'ignore') {
      this.log.info(
        { orgId: input.identity.orgId, runId, leaseEpoch: input.envelope.leaseEpoch },
        'stale or duplicate RUN_PLACE ignored',
      );
      return;
    }
    if (start.kind === 'await') {
      await start.promise;
      return;
    }
    const placed = this.placeOnce(input, start.permit);
    start.permit.attach(placed);
    try {
      await placed;
    } finally {
      start.permit.finish();
    }
  }

  private async placeOnce(input: PlaceRunInput, permit: PlacementPermit): Promise<void> {
    const orgId = input.identity.orgId;
    const runId = input.envelope.runId;
    const snapshot = await this.replica.get(orgId);
    if (!permit.isCurrent()) {
      return;
    }
    if (!snapshot) {
      this.log.warn({ orgId, runId }, 'RUN_PLACE refused: no compatible org execution snapshot');
      rejectPlacedRun(input, 'org execution snapshot missing on worker');
      return;
    }
    if (!(await this.replica.isReadyForRevision(orgId, input.envelope.configRevision))) {
      const accepted = await this.replica.acceptedRevision(orgId);
      if (!permit.isCurrent()) {
        return;
      }
      this.log.warn(
        {
          orgId,
          runId,
          configRevision: input.envelope.configRevision,
          accepted,
        },
        'RUN_PLACE refused: snapshot revision mismatch',
      );
      rejectPlacedRun(
        input,
        `snapshot revision mismatch: need ${input.envelope.configRevision}, accepted ${accepted ?? 'none'}`,
      );
      return;
    }
    const deps = await this.depsFor(input.identity, input.envelope);
    if (!permit.isCurrent()) {
      return;
    }
    writePlacedRunRecord(this.layout, orgId, input.envelope);
    const settlement = settlementOf();
    const handle = executePlacedRun(deps, input, () => {
      this.sessions.remove(runId, handle);
      this.sessions.markSettled(runId, input.envelope.leaseEpoch);
      deletePlacedRunRecord(this.layout, orgId, runId, input.envelope.leaseEpoch);
      settlement.resolve();
    });
    this.sessions.add(runId, orgId, input.envelope.leaseEpoch, handle, settlement.promise);
  }

  private async depsFor(
    identity: OrgNodeIdentity,
    envelope: TaskEnvelope,
  ): Promise<WorkExecutorDeps> {
    const snapshot = await this.replica.get(identity.orgId);
    if (!snapshot) {
      throw new Error('org execution snapshot missing on worker');
    }
    const agents = createSnapshotAgentRegistry(snapshot);
    const providers = createSnapshotProviderPort(snapshot);
    const models = createSnapshotModelPort(snapshot);
    const sources = createSnapshotSourceRegistry(snapshot);
    const sourceLocation = createSnapshotSourceLocation(sources, this.materializations, snapshot);
    const orgSettings = createSnapshotOrgSettings(snapshot);
    const tracker = new RelayIssueTrackerPort({
      relayUrl: identity.relayUrl,
      orgId: identity.orgId,
      token: identity.token,
      runId: envelope.runId,
    });
    return {
      agents,
      providers,
      models,
      sources,
      sourceLocation,
      layout: this.layout,
      persistence: this.persistence,
      transactions: this.transactions,
      machineConfig: this.machineConfig,
      containers: this.containers,
      fileRules: createSnapshotFileRules(snapshot),
      knowledge: {
        search: this.knowledgeSearch,
        store: this.knowledgeStore,
        sources,
      },
      plugins: this.plugins,
      sourceSkills: this.sourceSkills,
      orgSettings,
      toolchain: this.toolchain,
      directory: this.directory,
      inbox: this.inbox,
      issueTracker: tracker,
      boardWatchdog: tracker.board,
      ...(this.modelGateFactory ? { modelGateFactory: this.modelGateFactory } : {}),
      logger: this.log,
    };
  }

  resumeAsk(command: PlacedResumeAskCommand, ctx: ResumeAskContext): Promise<void> {
    const active = this.sessions.get(command.runId);
    if (active) {
      return active.resumeAsk(toPlacedResume(command));
    }
    return this.sessions.runStart(command.runId, async () => {
      const handle = this.sessions.get(command.runId);
      if (handle) {
        return handle.resumeAsk(toPlacedResume(command));
      }
      return this.rebuildAndResume(command, ctx);
    });
  }

  private async rebuildAndResume(
    command: PlacedResumeAskCommand,
    ctx: ResumeAskContext,
    missing: 'fail' | 'leave' = 'fail',
  ): Promise<void> {
    const orgId = ctx.identity.orgId;
    const envelope = readPlacedRunRecord(this.layout, orgId, command.runId);
    const relayLastSeq = command.relayLastSeq ?? 0;
    const leaseEpoch = command.leaseEpoch ?? envelope?.leaseEpoch ?? 0;
    const persistEvents =
      ctx.persistEvents === undefined
        ? undefined
        : (events: SessionEvent[]) => ctx.persistEvents?.(command.runId, leaseEpoch, events);
    if (
      !envelope ||
      !(await this.replica.get(orgId)) ||
      !(await this.replica.isReadyForRevision(orgId, envelope.configRevision))
    ) {
      this.log.warn(
        { orgId, runId: command.runId, askId: command.askId },
        'run resume cannot rebuild: placement record or snapshot missing',
      );
      if (missing === 'leave') {
        return;
      }
      notifyWorkerRunFailed({
        runId: command.runId,
        leaseEpoch,
        relayLastSeq,
        reason: 'worker cannot restore the run: placement record or snapshot missing',
        sendFrame: ctx.sendFrame,
        ...(persistEvents ? { persistEvents } : {}),
      });
      return;
    }
    const settlement = settlementOf();
    const deps = await this.depsFor(ctx.identity, envelope);
    const handle = resumePlacedRun(
      deps,
      {
        identity: ctx.identity,
        envelope,
        resume: toPlacedResume(command),
        sendFrame: ctx.sendFrame,
        ...(persistEvents ? { persistEvents } : {}),
        relayLastSeq,
        leaseEpoch,
      },
      () => {
        this.sessions.remove(command.runId, handle);
        this.sessions.markSettled(command.runId, leaseEpoch);
        settlement.resolve();
      },
    );
    this.sessions.add(command.runId, ctx.identity.orgId, leaseEpoch, handle, settlement.promise);
    return Promise.resolve();
  }

  cancel(runId: string, reason?: string): void {
    this.sessions.cancel(runId, reason);
  }

  cancelOrg(orgId: string): Promise<void> {
    return this.sessions.cancelOrg(orgId);
  }

  async resumeApproval(command: PlacedApprovalResumeCommand, ctx: ResumeAskContext): Promise<void> {
    try {
      await deliverApprovalResume({
        sessions: this.sessions,
        command,
        rebuild: (resume) =>
          this.rebuildAndResume({ runId: command.runId, ...resume }, ctx, 'leave'),
      });
    } catch (error) {
      this.log.warn(
        { runId: command.runId, interruptId: command.interruptId, error },
        'APPROVAL_RESUME failed on worker',
      );
    }
  }

  expireRun(runId: string): void {
    this.cancel(runId);
  }
}
