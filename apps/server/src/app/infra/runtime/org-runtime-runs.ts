import type { MessageQuote, RunAcceptedResponse, RunEnvironment } from '@harnesys/contracts';
import type {
  Attachment,
  PendingSessionEvent,
  RunAttribution,
  RunLifecycleStore,
  SessionHandle,
} from 'harnesys';
import { RUN_NON_TERMINAL } from 'harnesys';
import type { RunIsolation } from '../../domain/fleet/placement.ts';
import {
  RunConflictException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';

export interface SendThreadMessageInput {
  threadId: string;
  runId?: string;
  text?: string;
  mode?: string;
  attachments?: Attachment[];
  quote?: MessageQuote;
  mentionedActorIds?: string[];
  skills?: string[];
  clientEventId?: string;
  origin?: string;
  correlationId?: string;
  author?: {
    provider: string;
    providerUserId: string;
    displayName: string;
    actorId?: string;
  };
  environment?: RunEnvironment;
  isolation?: RunIsolation;
  branch?: string;
  attribution?: RunAttribution;
  triggerInstanceId?: string;
  agentId: string;
  triggerThreadSeq?: number;
}

export interface RunControlDeps {
  lifecycle: RunLifecycleStore;
  requestedSkills: Map<string, string[]>;
  requestedModes: Map<string, string | undefined>;
  sessionFor: (threadId: string, agentId: string) => Promise<SessionHandle>;
  kick: () => void;
  abortRun?: (runId: string, reason?: string) => void;
}

export async function sendThreadMessage(
  deps: RunControlDeps,
  input: SendThreadMessageInput,
): Promise<RunAcceptedResponse> {
  const handle = await deps.sessionFor(input.threadId, input.agentId);
  const clientEventId = input.clientEventId ?? crypto.randomUUID();
  deps.requestedSkills.set(input.threadId, input.skills ?? []);
  deps.requestedModes.set(input.threadId, input.mode);
  const { runId } = await handle.send(
    {
      text: input.text,
      ...(input.environment ? { environmentJson: JSON.stringify(input.environment) } : {}),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      ...(input.quote ? { quote: input.quote } : {}),
      ...(input.mentionedActorIds && input.mentionedActorIds.length > 0
        ? { mentionedActorIds: input.mentionedActorIds }
        : {}),
      ...(input.origin ? { origin: input.origin } : {}),
      ...(input.author ? { author: input.author } : {}),
      ...(input.attribution ? { attribution: input.attribution } : {}),
      ...(input.triggerInstanceId ? { triggerInstanceId: input.triggerInstanceId } : {}),
    },
    {
      clientEventId,
      ...(input.runId ? { runId: input.runId } : {}),
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      ...(input.triggerThreadSeq !== undefined ? { triggerThreadSeq: input.triggerThreadSeq } : {}),
    },
  );
  return { runId, threadId: input.threadId, status: 'queued' as const };
}

const CANCEL_TRANSITION_ATTEMPTS = 3;

export async function cancelThreadRun(
  deps: RunControlDeps,
  runId: string,
  reason = 'run cancelled',
): Promise<void> {
  let rec = await deps.lifecycle.get(runId);
  if (!rec) {
    throw new ThreadValidationException(`run not found: ${runId}`);
  }
  const cancelled = {
    type: 'run.cancelled',
    reason,
  } as PendingSessionEvent;
  for (let attempt = 0; attempt < CANCEL_TRANSITION_ATTEMPTS; attempt += 1) {
    if (!RUN_NON_TERMINAL.includes(rec.status)) {
      return;
    }
    deps.abortRun?.(runId, reason);
    try {
      await deps.lifecycle.transition(runId, rec.leaseEpoch, {
        from: rec.status,
        to: 'cancelled',
        interruptId: null,
        waitFireAt: null,
        wakeKey: null,
        stopReason: reason,
        events: [cancelled],
      });
      return;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code !== 'lease_stale' && code !== 'already_resumed') {
        throw error;
      }
      const fresh = await deps.lifecycle.get(runId);
      if (!fresh) {
        throw new ThreadValidationException(`run not found: ${runId}`);
      }
      rec = fresh;
    }
  }
  throw new RunConflictException(`run ${runId} changed state while cancelling`, { runId });
}

export async function retryThreadRun(
  deps: RunControlDeps,
  runId: string,
): Promise<{ runId: string }> {
  const rec = await deps.lifecycle.get(runId);
  if (!rec) {
    throw new ThreadValidationException(`run not found: ${runId}`);
  }
  if (rec.status === 'needs_input') {
    throw new RunConflictException(`run has pending ask: ${runId}`, { runId });
  }
  if (rec.status === 'running') {
    const expired = rec.leaseExpiresAt !== undefined && rec.leaseExpiresAt < Date.now();
    if (!expired) {
      throw new RunConflictException(`run lease held: ${runId}`, { runId });
    }
  }
  await deps.lifecycle.transition(runId, rec.leaseEpoch, {
    from: rec.status,
    to: 'queued',
    advanceAttempt: true,
    interruptId: null,
    waitFireAt: null,
    events: [
      {
        type: 'run.resumed',
        message: rec.parentRunId === undefined ? 'run retried by user' : 'subagent retried by user',
      },
    ],
  });
  deps.kick();
  return { runId };
}

export function detachedRunControlDeps(lifecycle: RunLifecycleStore): RunControlDeps {
  return {
    lifecycle,
    requestedSkills: new Map<string, string[]>(),
    requestedModes: new Map<string, string | undefined>(),
    sessionFor: () => Promise.reject(new Error('runtime is not ready')),
    kick: () => {},
  };
}
