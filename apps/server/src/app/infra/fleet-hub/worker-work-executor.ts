import { Injectable, Logger } from '@harnesys/brix';
import type { OrgNodeIdentity, TaskEnvelope } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import { OrgExecutionReplicaPort } from '../../domain/fleet/org-execution-replica.port.ts';
import { KnowledgeSearchPort } from '../../domain/knowledge/knowledge-search.port.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { SourceSkillsPort } from '../../domain/skills/source-skills.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { registerOrgTeardownHook } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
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
import {
  executePlacedRun,
  type PlacedAskResume,
  type PlaceRunHandle,
  type PlaceRunInput,
  type WorkExecutorDeps,
} from './work-executor.ts';
import { notifyWorkerRunFailed } from './work-executor.util.ts';

interface ActivePlacedRun {
  readonly orgId: string;
  readonly handle: PlaceRunHandle;
  readonly settled: Promise<void>;
}

export class PlacedRunSessions {
  private readonly runs = new Map<string, ActivePlacedRun>();

  add(runId: string, orgId: string, handle: PlaceRunHandle, settled: Promise<void>): void {
    this.runs.set(runId, { orgId, handle, settled });
  }

  get(runId: string): PlaceRunHandle | undefined {
    return this.runs.get(runId)?.handle;
  }

  remove(runId: string, handle: PlaceRunHandle): void {
    if (this.runs.get(runId)?.handle === handle) {
      this.runs.delete(runId);
    }
  }

  cancel(runId: string): void {
    const run = this.runs.get(runId);
    if (run === undefined) {
      return;
    }
    run.handle.cancel();
    this.runs.delete(runId);
  }

  async cancelOrg(orgId: string): Promise<void> {
    const settled: Promise<void>[] = [];
    for (const [runId, run] of [...this.runs]) {
      if (run.orgId !== orgId) {
        continue;
      }
      run.handle.cancel();
      this.runs.delete(runId);
      settled.push(run.settled);
    }
    await Promise.all(settled);
  }
}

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
    private readonly machineConfig: MachineConfigPort,
    private readonly containers: WorkspaceContainerPort,
    private readonly knowledgeSearch: KnowledgeSearchPort,
    private readonly knowledgeStore: KnowledgeStorePort,
    private readonly plugins: PluginRuntimePort,
    private readonly sourceSkills: SourceSkillsPort,
    private readonly modelQuotaFactory: ModelQuotaFactoryPort,
    logger: Logger,
  ) {
    this.log = logger.child('worker-work-executor');
    registerOrgTeardownHook(layout, {
      drain: (orgId) => this.sessions.cancelOrg(orgId),
    });
  }

  async place(input: PlaceRunInput): Promise<void> {
    const snapshot = await this.replica.get(input.identity.orgId);
    if (!snapshot) {
      this.log.warn(
        { orgId: input.identity.orgId, runId: input.envelope.runId },
        'RUN_PLACE refused: no compatible org execution snapshot',
      );
      rejectPlacedRun(input, 'org execution snapshot missing on worker');
      return;
    }
    if (
      !(await this.replica.isReadyForRevision(input.identity.orgId, input.envelope.configRevision))
    ) {
      this.log.warn(
        {
          orgId: input.identity.orgId,
          runId: input.envelope.runId,
          configRevision: input.envelope.configRevision,
          accepted: await this.replica.acceptedRevision(input.identity.orgId),
        },
        'RUN_PLACE refused: snapshot revision mismatch',
      );
      rejectPlacedRun(
        input,
        `snapshot revision mismatch: need ${input.envelope.configRevision}, accepted ${(await this.replica.acceptedRevision(input.identity.orgId)) ?? 'none'}`,
      );
      return;
    }
    this.sessions.get(input.envelope.runId)?.cancel();
    const runId = input.envelope.runId;
    writePlacedRunRecord(this.layout, input.identity.orgId, input.envelope);
    const settlement = settlementOf();
    const deps = await this.depsFor(input.identity, input.envelope);
    const handle = executePlacedRun(deps, input, () => {
      this.sessions.remove(runId, handle);
      deletePlacedRunRecord(this.layout, input.identity.orgId, runId);
      settlement.resolve();
    });
    this.sessions.add(runId, input.identity.orgId, handle, settlement.promise);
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
    const sourceLocation = createSnapshotSourceLocation(
      sources,
      this.materializations,
      this.layout,
    );
    const orgSettings = createSnapshotOrgSettings(snapshot);
    return {
      agents,
      providers,
      models,
      sources,
      sourceLocation,
      layout: this.layout,
      persistence: this.persistence,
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
      issueTracker: new RelayIssueTrackerPort({
        relayUrl: identity.relayUrl,
        orgId: identity.orgId,
        token: identity.token,
        runId: envelope.runId,
      }),
      ...(this.modelQuotaFactory ? { modelQuotaFactory: this.modelQuotaFactory } : {}),
      logger: this.log,
    };
  }

  resumeAsk(
    command: {
      runId: string;
      askId: string;
      action: 'respond' | 'reject';
      payload?: unknown;
      note?: string;
      clientEventId?: string;
      threadId?: string;
      relayLastSeq?: number;
      leaseEpoch?: number;
    },
    ctx: ResumeAskContext,
  ): Promise<void> {
    const handle = this.sessions.get(command.runId);
    if (handle) {
      return handle.resumeAsk(toPlacedResume(command));
    }
    return this.rebuildAndResume(command, ctx);
  }

  private async rebuildAndResume(
    command: {
      runId: string;
      askId: string;
      action: 'respond' | 'reject';
      payload?: unknown;
      note?: string;
      clientEventId?: string;
      relayLastSeq?: number;
      leaseEpoch?: number;
    },
    ctx: ResumeAskContext,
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
        'WORK_ASK_RESUME cannot rebuild: placement record or snapshot missing',
      );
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
        settlement.resolve();
      },
    );
    this.sessions.add(command.runId, ctx.identity.orgId, handle, settlement.promise);
    return Promise.resolve();
  }

  cancel(runId: string): void {
    this.sessions.cancel(runId);
  }

  cancelOrg(orgId: string): Promise<void> {
    return this.sessions.cancelOrg(orgId);
  }

  resumeApproval(command: {
    approvalId: string;
    runId: string;
    interruptId: string;
    decision: 'approve' | 'approve_once' | 'deny';
    scope?: 'once' | 'run' | 'always';
  }): void {
    this.log.info(
      {
        runId: command.runId,
        approvalId: command.approvalId,
        interruptId: command.interruptId,
        decision: command.decision,
      },
      'APPROVAL_RESUME received on worker',
    );
  }

  expireRun(runId: string): void {
    this.cancel(runId);
  }
}

export interface ResumeAskContext {
  identity: OrgNodeIdentity;
  sendFrame: (payload: string) => void;
  persistEvents?: (runId: string, leaseEpoch: number, events: SessionEvent[]) => void;
}

function toPlacedResume(command: {
  askId: string;
  action: 'respond' | 'reject';
  payload?: unknown;
  note?: string;
  clientEventId?: string;
}): PlacedAskResume {
  return command.action === 'reject'
    ? {
        action: 'reject',
        askId: command.askId,
        note: command.note,
        clientEventId: command.clientEventId,
      }
    : {
        action: 'respond',
        askId: command.askId,
        payload: command.payload,
        clientEventId: command.clientEventId,
      };
}
