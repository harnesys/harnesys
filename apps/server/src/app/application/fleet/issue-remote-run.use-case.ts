// biome-ignore-all lint/style/noExcessiveLinesPerFile: remote run dispatch orchestration
import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import {
  DEFAULT_MODE_ID,
  type MessageQuote,
  type RunAcceptedResponse,
  type RunEnvironment,
  type TaskEnvelope,
  type TaskEnvelopeAttachment,
} from '@harnesys/contracts';
import { type Attachment, quoteBlockText, type RunAttribution } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeSnapshotAckPort } from '../../domain/fleet/node-snapshot-ack.port.ts';
import {
  legacyWorkspaceFieldsOf,
  type PlacementTrigger,
} from '../../domain/fleet/pending-placement.ts';
import type {
  PlacementProfileSource,
  PlacementResult,
  RunIsolation,
} from '../../domain/fleet/placement.ts';
import { WORK_CLAIM_LEASE_SEC } from '../../domain/fleet/work-claim.constants.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { modeShellSpecOf } from '../../domain/mode-presets/preset-shell-merge.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { toPlacementEvent } from '../threads/resolve-run-placement.ts';
import { runModeOf } from '../threads/thread.helpers.ts';
import { BuildOrgExecutionSnapshotUseCase } from './build-org-execution-snapshot.use-case.ts';
import {
  type IssueWaitingRunInput,
  IssueWaitingRunUseCase,
  toEnvelopeAttachments,
} from './issue-waiting-run.use-case.ts';
export interface IssueRemoteRunInput {
  orgId: string;
  threadId: string;
  agent: AgentRecord;
  nodeId: string;
  runId?: string;
  attribution: RunAttribution;
  placement?: PlacementResult;
  text?: string;
  quote?: MessageQuote;
  mode?: string;
  attachments?: Attachment[];
  attachmentMetas?: TaskEnvelopeAttachment[];
  skills?: string[];
  mentionedActorIds?: string[];
  clientEventId?: string;
  origin?: string;
  correlationId?: string;
  environment?: RunEnvironment;
  triggerInstanceId?: string;
  trigger?: PlacementTrigger;
  isolation?: RunIsolation;
  expiresAt?: string | null;
}
@Injectable()
export class IssueRemoteRunUseCase {
  constructor(
    private readonly executor: LocalExecutorPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly events: FleetEventsPort,
    private readonly buildSnapshot: BuildOrgExecutionSnapshotUseCase,
    private readonly snapshotAcks: NodeSnapshotAckPort,
    private readonly modes: ModePresetRegistryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly issueWaiting: IssueWaitingRunUseCase,
  ) {}
  async execute(input: IssueRemoteRunInput): Promise<RunAcceptedResponse> {
    await this.validateMode(input.orgId, input.mode);
    const snapshot = await this.buildSnapshot.execute(input.orgId);
    if (
      !(await this.snapshotAcks.isReadyForRevision(input.orgId, input.nodeId, snapshot.revision))
    ) {
      return await this.deferUntilSnapshotReady(input, snapshot.revision);
    }
    const configRevision = snapshot.revision;
    const lifecycle = await this.executor.lifecycle(input.orgId);
    const runId = input.runId ?? randomUUID();
    const clientEventId = input.clientEventId ?? randomUUID();
    const attachmentMetas = input.attachmentMetas ?? toEnvelopeAttachments(input.attachments ?? []);
    const userEvents = remoteUserEvents(input, clientEventId, attachmentMetas);
    const created = await lifecycle.create(
      {
        runId,
        threadId: input.threadId,
        agentId: input.agent.id,
        agentName: input.agent.name,
        attribution: input.attribution,
        ...(input.environment ? { environmentJson: JSON.stringify(input.environment) } : {}),
        ...(input.triggerInstanceId === undefined
          ? {}
          : { triggerInstanceId: input.triggerInstanceId }),
      },
      userEvents,
    );
    const waitPrompt = `placed on host ${input.nodeId}`;
    await lifecycle.transition(created.runId, created.leaseEpoch, {
      from: 'queued',
      to: 'waiting',
      events: [
        {
          type: 'wait.started',
          askId: randomUUID(),
          mode: 'gate',
          source: 'wait',
          prompt: waitPrompt,
        },
      ],
    });
    const leaseEpoch = 1;
    const expiresAt = new Date(Date.now() + WORK_CLAIM_LEASE_SEC * 1000).toISOString();
    const thread = await this.threads.findById(input.orgId, input.threadId);
    const modeShellSpec = await modeShellSpecOf(
      this.modes,
      input.orgId,
      input.mode ?? (thread ? runModeOf(thread) : undefined),
    );
    const claim = await this.claims.grant({
      orgId: input.orgId,
      runId: created.runId,
      nodeId: input.nodeId,
      leaseEpoch,
      leaseUntil: expiresAt,
      token: randomUUID(),
    });
    if (!claim) {
      await lifecycle.transition(created.runId, leaseEpoch, {
        from: 'waiting',
        to: 'failed',
        events: [{ type: 'run.failed', message: 'claim denied' }],
      });
      return { runId: created.runId, threadId: input.threadId, status: 'failed' };
    }
    this.events.emit(input.orgId);
    const afterWait = await lifecycle.get(created.runId);
    const envelope = buildRemoteEnvelope({
      input,
      runId: created.runId,
      clientEventId,
      leaseEpoch,
      expiresAt,
      relayLastSeq: afterWait?.lastSeq ?? 0,
      configRevision,
      attachmentMetas,
      ...(modeShellSpec ? { modeShellSpec } : {}),
    });
    assertEnvelopeNamesOnly(envelope);
    const command = { type: 'RUN_PLACE' as const, envelope };
    await this.commands.enqueue(input.orgId, input.nodeId, command);
    await this.hub.routeCommand(input.orgId, input.nodeId, command);
    return {
      runId: created.runId,
      threadId: input.threadId,
      status: 'queued',
    };
  }

  private async validateMode(orgId: string, mode: string | undefined): Promise<void> {
    if (!mode || mode === DEFAULT_MODE_ID) {
      return;
    }
    if (!(await this.modes.findById(orgId, mode))) {
      throw new ThreadValidationException(`unsupported mode: ${mode}`);
    }
  }

  private async deferUntilSnapshotReady(
    input: IssueRemoteRunInput,
    configRevision: number,
  ): Promise<RunAcceptedResponse> {
    const ack = await this.snapshotAcks.find(input.orgId, input.nodeId);
    const online = this.hub.hasPeer(input.orgId, input.nodeId);
    if (ack?.status === 'incompatible' && ack.revision === configRevision) {
      throw new ThreadValidationException(
        `node ${input.nodeId} rejected org config revision ${configRevision}; update Harnesys on that machine`,
      );
    }
    if (online) {
      await this.buildSnapshot.pushToNode(input.orgId, input.nodeId);
    }
    const placement = input.placement;
    const profileId = placement && 'request' in placement ? placement.request.profileId : 'default';
    const profileSource =
      placement && 'request' in placement ? placement.request.profileSource : 'organization';
    const reason = online
      ? `syncing org config revision ${configRevision} to node ${input.nodeId}`
      : `node ${input.nodeId} offline; waiting to sync org config revision ${configRevision}`;
    return await this.issueWaiting.execute(
      deferredWaitingInput(input, {
        profileId,
        profileSource,
        reason,
        configRevision,
        placement,
      }),
    );
  }
}

function deferredWaitingInput(
  input: IssueRemoteRunInput,
  context: {
    profileId: string;
    profileSource: PlacementProfileSource;
    reason: string;
    configRevision: number;
    placement: PlacementResult | undefined;
  },
): IssueWaitingRunInput {
  const runId = input.runId ?? randomUUID();
  return {
    orgId: input.orgId,
    threadId: input.threadId,
    runId,
    profileId: context.profileId,
    agentId: input.agent.id,
    agentName: input.agent.name,
    priority: 3,
    ...waitingOriginOf(input),
    reason: context.reason,
    attribution: input.attribution,
    ...(input.triggerInstanceId === undefined
      ? {}
      : { triggerInstanceId: input.triggerInstanceId }),
    candidatesJson: JSON.stringify(context.placement?.candidates ?? []),
    configRevision: context.configRevision,
    placementEvent: toPlacementEvent(
      context.placement ?? {
        kind: 'unavailable',
        request: {
          runId,
          profileId: context.profileId,
          profileSource: context.profileSource,
          requiredSources: [],
        },
        candidates: [],
        reason: context.reason,
      },
    ),
    text: input.text,
    mode: input.mode,
    ...(input.skills ? { skills: input.skills } : {}),
    ...(input.attachments ? { attachments: input.attachments } : {}),
    ...(input.attachmentMetas ? { attachmentMetas: input.attachmentMetas } : {}),
    ...(input.mentionedActorIds && input.mentionedActorIds.length > 0
      ? { mentionedActorIds: input.mentionedActorIds }
      : {}),
    clientEventId: input.clientEventId,
    correlationId: input.correlationId,
    ...(input.environment ? { environment: input.environment } : {}),
    expiresAt: input.expiresAt ?? null,
    profileSource: context.profileSource,
  };
}

interface WaitingOrigin {
  trigger: PlacementTrigger;
  environment?: RunEnvironment;
}

function waitingOriginOf(input: IssueRemoteRunInput): WaitingOrigin {
  return {
    trigger: input.trigger ?? { kind: 'chat', id: input.threadId },
    ...(input.environment ? { environment: input.environment } : {}),
  };
}

function remoteUserEvents(
  input: IssueRemoteRunInput,
  clientEventId: string,
  attachmentMetas: TaskEnvelopeAttachment[],
) {
  return [
    {
      type: 'user' as const,
      text: input.text ?? '',
      clientEventId,
      ...(input.origin ? { origin: input.origin } : {}),
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      ...(input.quote ? { quote: input.quote } : {}),
      ...(input.mentionedActorIds && input.mentionedActorIds.length > 0
        ? { mentionedActorIds: input.mentionedActorIds }
        : {}),
      ...(attachmentMetas.length > 0
        ? {
            attachments: attachmentMetas.map((item) => ({
              id: item.id,
              kind: item.kind,
              name: item.name,
              mediaType: item.mediaType,
              path: item.id,
            })),
          }
        : {}),
    },
    ...(input.placement ? [toPlacementEvent(input.placement)] : []),
  ];
}

export function buildRemoteEnvelope(args: {
  input: IssueRemoteRunInput;
  runId: string;
  clientEventId: string;
  leaseEpoch: number;
  expiresAt: string;
  relayLastSeq: number;
  configRevision: number;
  attachmentMetas: TaskEnvelopeAttachment[];
  modeShellSpec?: Record<string, unknown>;
}): TaskEnvelope {
  const { input } = args;
  return {
    threadId: input.threadId,
    runId: args.runId,
    agentId: input.agent.id,
    secretNames: input.agent.secretNames,
    varNames: [],
    leaseEpoch: args.leaseEpoch,
    expiresAt: args.expiresAt,
    inputText: input.quote
      ? `${quoteBlockText(input.quote)}${input.text ?? ''}`
      : (input.text ?? ''),
    clientEventId: args.clientEventId,
    relayLastSeq: args.relayLastSeq,
    configRevision: args.configRevision,
    attachments: args.attachmentMetas,
    attribution: input.attribution,
    ...(input.mode ? { mode: input.mode } : {}),
    ...(args.modeShellSpec ? { modeShellSpec: args.modeShellSpec } : {}),
    ...(input.environment ? { environment: input.environment } : {}),
    ...legacyWorkspaceFieldsOf(input.environment),
    ...(input.skills?.length ? { skills: input.skills } : {}),
    ...(input.mentionedActorIds && input.mentionedActorIds.length > 0
      ? { mentionedActorIds: input.mentionedActorIds }
      : {}),
    ...(input.isolation?.mode === 'container' ? { isolation: input.isolation } : {}),
  };
}

function assertEnvelopeNamesOnly(envelope: TaskEnvelope): void {
  const json = JSON.stringify(envelope);
  if (/"values"\s*:/.test(json)) {
    throw new Error('task envelope must not include secret values');
  }
}
