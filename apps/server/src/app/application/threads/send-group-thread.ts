import type { AcceptedRunResponse } from '@harnesys/contracts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { resolveAttachmentsOf } from './send-thread-attachments.ts';
import { SendThreadMessageUseCase } from './send-thread-message.use-case.ts';
import type { SendThreadRunRequest } from './send-thread-run.use-case.ts';
import { appUserAuthor } from './send-thread-run-helpers.ts';

export interface GroupSendDeps {
  attachments: AttachmentRepositoryPort;
  users: UserRepository;
  actors: ActorDirectoryPort;
  layout: HostFsLayoutPort;
  sendMessage: SendThreadMessageUseCase;
}

export async function sendGroupThread(
  deps: GroupSendDeps,
  request: SendThreadRunRequest,
  thread: ThreadRecord,
  responders: readonly string[],
  message?: string,
): Promise<AcceptedRunResponse> {
  const attachments = await resolveAttachmentsOf(
    deps.attachments,
    request.orgId,
    thread.id,
    request.body.attachmentIds,
    deps.layout.threadDir(request.orgId, thread.id),
  );
  const author = await appUserAuthor(deps, request.orgId, request.attribution.startedByUserId);
  const stored = await deps.sendMessage.execute({
    orgId: request.orgId,
    threadId: thread.id,
    text: request.body.text ?? '',
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(request.body.origin ? { origin: request.body.origin } : {}),
    ...(request.body.clientEventId ? { clientEventId: request.body.clientEventId } : {}),
    ...(request.body.mode ? { mode: request.body.mode } : {}),
    ...(request.body.quote ? { quote: request.body.quote } : {}),
    ...(request.body.mentionedActorIds && request.body.mentionedActorIds.length > 0
      ? { mentionedActorIds: request.body.mentionedActorIds }
      : {}),
    ...(author ? { author } : {}),
    targetAgentIds: [...responders],
    attribution: request.attribution,
    triggerId: request.trigger?.id ?? thread.id,
  });
  return message === undefined || stored.status !== 'stored' ? stored : { ...stored, message };
}
