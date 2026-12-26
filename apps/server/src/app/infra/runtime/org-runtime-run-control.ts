import type { Logger } from '@harnesys/brix';
import { isMemoryUsagePurpose } from '@harnesys/contracts';
import { BACKGROUND_AGENT_ORIGIN } from '@harnesys/studio-shared';
import {
  type BackgroundSpawnHandle,
  type BackgroundToolStatus,
  knownBackgroundAgentsText,
  type RunEngine,
  type RunEventStore,
  type RunToolControl,
  type SessionEvent,
  type SpawnEffectsJournal,
} from 'harnesys';
import type { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { enqueueThreadMessage } from '../org-sqlite/thread-message-queue.store.ts';
import type { OrgStoreScope } from './org-runtime.types.ts';
import type { DelegationControl } from './org-runtime-delegate.ts';
import {
  type BackgroundBudgetHit,
  type BackgroundQuota,
  type BackgroundUsage,
  backgroundReportTextOf,
} from './spawn-report-format.ts';

export { backgroundReportTextOf } from './spawn-report-format.ts';

const TAIL_EVENTS = 240;
const TAIL_MAX_CHARS = 600;
const TAIL_RUN_MAX_CHARS = 200;
const NO_RUNNING_AGENT = 'no running background agent with this spawnId in this thread';

interface TailStep {
  kind: 'text' | 'reasoning' | 'marker';
  text: string;
}

function tailStepsOf(event: SessionEvent): TailStep[] {
  if (event.type === 'model.usage') {
    if (isMemoryUsagePurpose(event.purpose)) {
      return [];
    }
    return [
      ...(event.reasoning ? [{ kind: 'reasoning' as const, text: event.reasoning }] : []),
      ...(event.text ? [{ kind: 'text' as const, text: event.text }] : []),
    ];
  }
  if (event.type === 'tool' && typeof event.name === 'string') {
    return [{ kind: 'marker', text: `${event.name}:${String(event.phase ?? '')}` }];
  }
  if (event.type === 'done' || event.type === 'run.failed') {
    return [{ kind: 'marker', text: `[${event.type}]` }];
  }
  return [];
}

function mergeTailSteps(steps: TailStep[]): TailStep[] {
  const merged: TailStep[] = [];
  for (const step of steps) {
    const last = merged.at(-1);
    if (last !== undefined && last.kind === step.kind && step.kind !== 'marker') {
      last.text += step.text;
    } else {
      merged.push({ ...step });
    }
  }
  return merged;
}

function tailPartText(step: TailStep): string {
  if (step.kind === 'marker') {
    return step.text;
  }
  const flat = step.text.replace(/\s+/g, ' ').trim();
  const clipped = flat.length > TAIL_RUN_MAX_CHARS ? `…${flat.slice(-TAIL_RUN_MAX_CHARS)}` : flat;
  return step.kind === 'reasoning' ? `thinking: ${clipped}` : clipped;
}

function tailPartsOf(events: SessionEvent[]): string[] {
  const steps = mergeTailSteps(events.slice(-TAIL_EVENTS).flatMap(tailStepsOf));
  const parts: string[] = [];
  for (const step of steps) {
    const text = tailPartText(step);
    if (text !== '') {
      parts.push(text);
    }
  }
  return parts;
}

export function tailTextOf(events: SessionEvent[]): string | undefined {
  const parts = tailPartsOf(events);
  if (parts.length === 0) {
    return undefined;
  }
  return parts.join(' | ').slice(-TAIL_MAX_CHARS);
}

function statusOfHandle(
  handle: BackgroundSpawnHandle,
  tail: string | undefined,
): BackgroundToolStatus {
  return {
    runId: handle.runId,
    threadId: handle.threadId,
    spawnId: handle.spawnId,
    agentId: handle.agentId,
    ...(handle.agentName !== undefined ? { agentName: handle.agentName } : {}),
    status: handle.status,
    ...(handle.output !== undefined ? { output: handle.output } : {}),
    ...(handle.error !== undefined ? { error: handle.error } : {}),
    ...(handle.blocked !== undefined ? { blocked: handle.blocked } : {}),
    ...(handle.budget !== undefined ? { budget: handle.budget } : {}),
    ...(handle.quota !== undefined ? { quota: handle.quota } : {}),
    ...(handle.usage !== undefined ? { usage: handle.usage } : {}),
    ...(handle.effects !== undefined ? { effects: handle.effects } : {}),
    ...(handle.caps !== undefined ? { caps: handle.caps } : {}),
    ...(handle.toolUse !== undefined ? { toolUse: handle.toolUse } : {}),
    ...(handle.status === 'running'
      ? { idleMs: Math.max(0, Date.now() - handle.lastActivityAt) }
      : {}),
    ...(tail !== undefined ? { tail } : {}),
  };
}

async function statusHandleOf(
  events: RunEventStore,
  handle: BackgroundSpawnHandle,
): Promise<BackgroundToolStatus> {
  const tail = await events
    .tail(handle.spawnId, 0)
    .then(tailTextOf)
    .catch(() => undefined);
  return statusOfHandle(handle, tail);
}

export function createOrgRunControl(
  engine: RunEngine,
  events: RunEventStore,
  { transactions, persistence, orgId }: OrgStoreScope,
  delegation?: () => DelegationControl | undefined,
): RunToolControl {
  return {
    status: (threadId, spawnId) => {
      const handles = engine.backgroundListByThread(threadId);
      const filtered =
        spawnId === undefined ? handles : handles.filter((h) => h.spawnId === spawnId);
      return Promise.all(filtered.map((handle) => statusHandleOf(events, handle)));
    },
    send: async (threadId, spawnId, text) => {
      if (runningHandleOf(engine, threadId, spawnId) === null) {
        return { ok: false, error: noRunningAgentError(engine, threadId, spawnId) };
      }
      const result = await enqueueThreadMessage(transactions, persistence, orgId, {
        threadId,
        text,
        origin: 'agent',
        targetRunId: spawnId,
      });
      return result.itemIds.length > 0
        ? { ok: true }
        : { ok: false, error: 'message was not queued (duplicate)' };
    },
    stop: (threadId, spawnId) => {
      if (runningHandleOf(engine, threadId, spawnId) === null) {
        const error = noRunningAgentError(engine, threadId, spawnId);
        return Promise.resolve({ ok: false as const, error });
      }
      engine.abort(spawnId);
      return Promise.resolve({ ok: true as const });
    },
    delegateSpawn: async (input) => {
      const control = delegation?.();
      if (control === undefined) {
        return { ok: false, error: 'agent delegation is unavailable in this runtime' };
      }
      return await control.spawn(input);
    },
    delegateSend: async (input) => {
      const control = delegation?.();
      if (control === undefined) {
        return { ok: false, error: 'agent delegation is unavailable in this runtime' };
      }
      return await control.send(input);
    },
    delegateHistory: async (input) => {
      const control = delegation?.();
      if (control === undefined) {
        return { ok: false, error: 'agent delegation is unavailable in this runtime' };
      }
      return await control.history(input);
    },
    delegateRetry: async (input) => {
      const control = delegation?.();
      if (control === undefined) {
        return { ok: false, error: 'agent delegation is unavailable in this runtime' };
      }
      return await control.retry(input);
    },
    delegateStop: async (input) => {
      const control = delegation?.();
      if (control === undefined) {
        return { ok: false, error: 'agent delegation is unavailable in this runtime' };
      }
      return await control.stop(input);
    },
  };
}

function noRunningAgentError(engine: RunEngine, threadId: string, spawnId: string): string {
  const known = knownBackgroundAgentsText(engine.backgroundListByThread(threadId));
  return known === ''
    ? `${NO_RUNNING_AGENT}: "${spawnId}" (no background agents in this thread)`
    : `${NO_RUNNING_AGENT}: "${spawnId}"; known: ${known}`;
}

function runningHandleOf(
  engine: RunEngine,
  threadId: string,
  spawnId: string,
): BackgroundSpawnHandle | null {
  const hit = engine
    .backgroundListByThread(threadId)
    .find((handle) => handle.spawnId === spawnId && handle.status === 'running');
  return hit ?? null;
}

interface BackgroundReportEnqueueInput {
  threadId: string;
  parentAgentId: string;
  spawnId: string;
  agentName?: string;
  agentId: string;
  output?: unknown;
  error?: { code: string; message: string };
  blocked?: Array<{ tool: string; reason: string }>;
  budget?: BackgroundBudgetHit;
  quota?: BackgroundQuota;
  usage?: BackgroundUsage;
  effects?: SpawnEffectsJournal;
  caps?: string[];
  toolUse?: { total: number; used: string[]; unused: string[] };
}

export interface BackgroundSpawnFailure {
  threadId: string;
  spawnId: string;
  code: string;
  message: string;
}

export function emitSpawnFailure(
  events: ThreadEventsPort | undefined,
  orgId: string,
  failure: BackgroundSpawnFailure,
): void {
  events?.emit(orgId, {
    type: 'failed',
    threadId: failure.threadId,
    runId: failure.spawnId,
    message: `${failure.code}: ${failure.message}`,
    at: new Date().toISOString(),
  });
}

export interface BackgroundReportDeps extends OrgStoreScope {
  onQueued?: (threadId: string) => void | Promise<void>;
  onSpawnFailed?: (failure: BackgroundSpawnFailure) => void;
  logger?: Logger;
}

export function createBackgroundReportFn(
  deps: BackgroundReportDeps,
): (input: BackgroundReportEnqueueInput) => Promise<void> {
  return (input) => {
    if (input.error !== undefined && input.error.code !== 'spawn_aborted') {
      deps.onSpawnFailed?.({
        threadId: input.threadId,
        spawnId: input.spawnId,
        code: input.error.code,
        message: input.error.message,
      });
    }
    return enqueueThreadMessage(deps.transactions, deps.persistence, deps.orgId, {
      threadId: input.threadId,
      text: backgroundReportTextOf(input),
      origin: BACKGROUND_AGENT_ORIGIN,
      targetAgentIds: [input.parentAgentId],
      clientEventId: backgroundReportClientEventId(input.spawnId),
    })
      .then(async () => {
        await deps.onQueued?.(input.threadId);
      })
      .catch((error: unknown) => {
        deps.logger?.child('background-report').warn(
          {
            threadId: input.threadId,
            spawnId: input.spawnId,
            error: error instanceof Error ? error.message : String(error),
          },
          'background report enqueue failed',
        );
      });
  };
}

export function backgroundReportClientEventId(spawnId: string): string {
  return `bg-report:${spawnId}`;
}
