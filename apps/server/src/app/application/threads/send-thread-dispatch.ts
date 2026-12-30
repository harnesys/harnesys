// biome-ignore-all lint/style/noExcessiveLinesPerFile: thread run dispatch orchestration
import type {
  AcceptedRunResponse,
  RunAcceptedResponse,
  RunEnvironment,
  SendThreadRunBody,
  WorkspaceRef,
} from '@harnesys/contracts';
import type { Attachment } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { PlacementResult, RunIsolation } from '../../domain/fleet/placement.ts';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { AdmitRunCapacityUseCase } from '../fleet/admit-run-capacity.use-case.ts';
import { IssueRemoteRunUseCase } from '../fleet/issue-remote-run.use-case.ts';
import { IssueWaitingRunUseCase } from '../fleet/issue-waiting-run.use-case.ts';
import { toPlacementEvent } from './resolve-run-placement.ts';
import { attributedRun } from './run-attribution.ts';
import { type AttachmentMeta, attachmentMetasOf } from './send-thread-attachments.ts';
import type { SendThreadRunRequest } from './send-thread-run.use-case.ts';

export interface SharedRunFields {
  environment?: RunEnvironment;
  isolation?: RunIsolation;
}

export function sharedRunFields(input: {
  environment: RunEnvironment;
  isolation: RunIsolation | undefined;
}): SharedRunFields {
  return {
    environment: input.environment,
    ...(input.isolation ? { isolation: input.isolation } : {}),
  };
}

export function explicitWorkspaceRef(body: SendThreadRunBody): WorkspaceRef | undefined {
  if (body.workspaceRef !== undefined) {
    return body.workspaceRef;
  }
  if (body.sourceId === undefined) {
    return undefined;
  }
  return body.worktreeId !== undefined
    ? { kind: 'worktree', sourceId: body.sourceId, worktreeId: body.worktreeId }
    : { kind: 'source', sourceId: body.sourceId };
}

export function legacyRunFieldsOf(environment: RunEnvironment): {
  sourceId?: string;
  worktreeId?: string;
} {
  const anchor = environment.anchor;
  if (anchor === null || anchor.kind !== 'source') {
    return {};
  }
  return {
    sourceId: anchor.sourceId,
    ...(anchor.worktreeId !== undefined ? { worktreeId: anchor.worktreeId } : {}),
  };
}

export interface RunDispatchDeps {
  admit: AdmitRunCapacityUseCase;
  admission: RunAdmissionPort;
  attachments: AttachmentRepositoryPort;
  executor: LocalExecutorPort;
  issueRemote: IssueRemoteRunUseCase;
  issueWaiting: IssueWaitingRunUseCase;
  machineConfig: MachineConfigPort;
}

export type RunDeferral =
  | { kind: 'capacity'; reason: string }
  | { kind: 'placement'; reason: string };

export interface PlacedRunResult {
  accepted: RunAcceptedResponse;
  deferral: RunDeferral | null;
}

export interface SendThreadRunResult {
  accepted: AcceptedRunResponse;
  deferral: RunDeferral | null;
}

export interface RunDispatchHooks {
  beforeWake?: (deferral: RunDispatchDeferral) => Promise<void>;
}

export interface RunDispatchDeferral {
  runId: string;
  deferral: Extract<RunDeferral, { kind: 'capacity' }>;
}

export interface RunDispatchInput {
  request: SendThreadRunRequest;
  thread: ThreadRecord;
  agent: AgentRecord;
  decision: PlacementResult;
  attachments: Attachment[];
  requestedSkills: string[];
  runText: string | undefined;
  environment: RunEnvironment;
}

export async function dispatchPlacedRun(
  deps: RunDispatchDeps,
  input: RunDispatchInput,
  hooks: RunDispatchHooks = {},
): Promise<PlacedRunResult> {
  const { request, thread, agent, decision, attachments, requestedSkills, environment } = input;
  const attachmentMetas = await attachmentMetasOf(
    deps.attachments,
    request.orgId,
    request.threadId,
    request.body.attachmentIds,
  );
  if (decision.kind === 'unavailable') {
    return {
      accepted: await issueWaiting(
        deps,
        {
          ...input,
          decision,
          reason: decision.reason,
          agentId: agent.id,
          agentName: agent.name,
          text: input.runText,
          attachmentMetas,
        },
        undefined,
      ),
      deferral: { kind: 'placement', reason: decision.reason },
    };
  }
  const capacity = await deps.admit.execute({
    orgId: request.orgId,
    runId: decision.request.runId,
    agent,
    trigger: request.trigger ?? { kind: 'chat', id: request.threadId },
  });
  if (capacity.kind === 'queued') {
    const deferral: Extract<RunDeferral, { kind: 'capacity' }> = {
      kind: 'capacity',
      reason: capacity.reason,
    };
    const beforeWake = hooks.beforeWake;
    return {
      accepted: await issueWaiting(
        deps,
        {
          ...input,
          decision,
          reason: capacity.reason,
          agentId: agent.id,
          agentName: agent.name,
          text: input.runText,
          attachmentMetas,
        },
        beforeWake === undefined
          ? undefined
          : () => beforeWake({ runId: decision.request.runId, deferral }),
      ),
      deferral,
    };
  }
  const sharedFields = sharedRunFields({
    environment,
    isolation: decision.request.isolation,
  });
  const localHostId = deps.machineConfig.get().id;
  const dispatch =
    decision.nodeId === localHostId
      ? () =>
          dispatchLocalRun({
            executor: deps.executor,
            runId: decision.request.runId,
            request,
            thread,
            agent,
            decision,
            runText: input.runText,
            attachments,
            skills: requestedSkills,
            sharedFields,
          })
      : () =>
          dispatchRemoteRun({
            issueRemote: deps.issueRemote,
            request,
            thread,
            agent,
            decision,
            runText: input.runText,
            attachments,
            skills: requestedSkills,
            attachmentMetas,
            sharedFields,
          });
  try {
    return { accepted: await dispatch(), deferral: null };
  } catch (error) {
    await deps.admission.release(request.orgId, decision.request.runId);
    throw error;
  }
}

async function issueWaiting(
  deps: RunDispatchDeps,
  input: RunDispatchInput & {
    decision: PlacementResult;
    reason: string;
    agentId: string;
    agentName: string;
    text: string | undefined;
    attachmentMetas: AttachmentMeta[];
  },
  beforeWake: (() => Promise<void>) | undefined,
): Promise<RunAcceptedResponse> {
  const decision = input.decision;
  const trigger = input.request.trigger ?? {
    kind: 'chat' as const,
    id: input.request.threadId,
  };
  return await deps.issueWaiting.execute(
    {
      orgId: input.request.orgId,
      threadId: input.thread.id,
      runId: decision.request.runId,
      profileId: decision.request.profileId,
      agentId: input.agentId,
      agentName: input.agentName,
      priority: input.request.priority ?? 3,
      trigger,
      reason: input.reason,
      attribution: attributedRun(input.request.attribution, null),
      ...(input.request.triggerInstanceId === undefined
        ? {}
        : { triggerInstanceId: input.request.triggerInstanceId }),
      candidatesJson: JSON.stringify(decision.candidates),
      configRevision: 0,
      placementEvent: toPlacementEvent(decision),
      text: input.text,
      ...(input.request.body.quote ? { quote: input.request.body.quote } : {}),
      mode: input.request.body.mode,
      ...(input.requestedSkills.length > 0 ? { skills: input.requestedSkills } : {}),
      ...(input.attachments.length > 0 ? { attachments: input.attachments } : {}),
      ...(input.attachmentMetas.length > 0 ? { attachmentMetas: input.attachmentMetas } : {}),
      clientEventId: input.request.body.clientEventId,
      origin: input.request.body.origin,
      correlationId: input.request.body.correlationId,
      expiresAt: input.request.expiresAt ?? null,
      ...legacyRunFieldsOf(input.environment),
      environment: input.environment,
      issueRuleProfileId: input.request.issueRuleProfileId,
      profileSource: decision.request.profileSource,
    },
    beforeWake,
  );
}

export async function dispatchLocalRun(input: {
  executor: LocalExecutorPort;
  runId: string;
  request: SendThreadRunRequest;
  thread: ThreadRecord;
  agent: AgentRecord;
  decision: Exclude<PlacementResult, { kind: 'unavailable' }>;
  runText: string | undefined;
  attachments: Attachment[];
  skills: string[];
  sharedFields: SharedRunFields;
}): Promise<RunAcceptedResponse> {
  const {
    executor,
    runId,
    request,
    thread,
    agent,
    decision,
    runText,
    attachments,
    skills,
    sharedFields,
  } = input;
  const accepted = await executor.send({
    orgId: request.orgId,
    runId,
    threadId: thread.id,
    agentId: agent.id,
    attribution: attributedRun(request.attribution, decision.nodeId),
    text: runText,
    ...(request.body.mode ? { mode: request.body.mode } : {}),
    ...(request.body.quote ? { quote: request.body.quote } : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(skills.length > 0 ? { skills } : {}),
    ...(request.body.mentionedActorIds && request.body.mentionedActorIds.length > 0
      ? { mentionedActorIds: request.body.mentionedActorIds }
      : {}),
    clientEventId: request.body.clientEventId,
    origin: request.body.origin,
    correlationId: request.body.correlationId,
    ...(request.triggerInstanceId === undefined
      ? {}
      : { triggerInstanceId: request.triggerInstanceId }),
    ...sharedFields,
    ...(request.branch ? { branch: request.branch } : {}),
  });
  const events = await executor.events(request.orgId);
  await events.appendForThread(thread.id, accepted.runId, [toPlacementEvent(decision)]);
  return accepted;
}

export async function dispatchRemoteRun(input: {
  issueRemote: IssueRemoteRunUseCase;
  request: SendThreadRunRequest;
  thread: ThreadRecord;
  agent: AgentRecord;
  decision: Exclude<PlacementResult, { kind: 'unavailable' }>;
  runText: string | undefined;
  attachments: Attachment[];
  skills: string[];
  attachmentMetas: AttachmentMeta[];
  sharedFields: SharedRunFields;
}): Promise<RunAcceptedResponse> {
  const { issueRemote, request, thread, agent, decision, runText, attachments, skills } = input;
  return await issueRemote.execute({
    orgId: request.orgId,
    threadId: thread.id,
    agent,
    nodeId: decision.nodeId,
    attribution: attributedRun(request.attribution, decision.nodeId),
    ...(request.triggerInstanceId === undefined
      ? {}
      : { triggerInstanceId: request.triggerInstanceId }),
    runId: decision.request.runId,
    placement: decision,
    text: runText,
    ...(request.body.quote ? { quote: request.body.quote } : {}),
    mode: request.body.mode,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(input.attachmentMetas.length > 0 ? { attachmentMetas: input.attachmentMetas } : {}),
    ...(skills.length > 0 ? { skills } : {}),
    ...(request.body.mentionedActorIds && request.body.mentionedActorIds.length > 0
      ? { mentionedActorIds: request.body.mentionedActorIds }
      : {}),
    clientEventId: request.body.clientEventId,
    origin: request.body.origin,
    correlationId: request.body.correlationId,
    ...input.sharedFields,
    ...(request.trigger !== undefined ? { trigger: request.trigger } : {}),
    expiresAt: request.expiresAt ?? null,
  });
}
