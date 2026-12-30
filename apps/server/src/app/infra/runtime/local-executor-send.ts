import type { SendLocalRunInput } from '../../domain/thread/local-executor.port.ts';
import type { OrgRuntimeSendInput } from './org-runtime.types.ts';

export function sendInputOf(input: SendLocalRunInput): OrgRuntimeSendInput {
  return {
    threadId: input.threadId,
    ...(input.runId ? { runId: input.runId } : {}),
    text: input.text,
    ...(input.mode ? { mode: input.mode } : {}),
    ...(input.quote ? { quote: input.quote } : {}),
    ...(input.mentionedActorIds && input.mentionedActorIds.length > 0
      ? { mentionedActorIds: input.mentionedActorIds }
      : {}),
    attachments: input.attachments,
    ...(input.skills?.length ? { skills: input.skills } : {}),
    clientEventId: input.clientEventId,
    ...(input.origin ? { origin: input.origin } : {}),
    correlationId: input.correlationId,
    ...(input.environment ? { environment: input.environment } : {}),
    ...(input.isolation ? { isolation: input.isolation } : {}),
    ...(input.branch ? { branch: input.branch } : {}),
    ...(input.attribution ? { attribution: input.attribution } : {}),
    ...(input.triggerInstanceId ? { triggerInstanceId: input.triggerInstanceId } : {}),
    agentId: input.agentId,
    ...(input.triggerThreadSeq !== undefined ? { triggerThreadSeq: input.triggerThreadSeq } : {}),
  };
}
