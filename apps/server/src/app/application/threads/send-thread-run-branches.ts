import type { AcceptedRunResponse } from '@harnesys/contracts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { sendGroupThread } from './send-group-thread.ts';
import type { SendThreadMessageUseCase } from './send-thread-message.use-case.ts';
import type { SendThreadRunRequest } from './send-thread-run.use-case.ts';
import type { ResponderResolution } from './send-thread-run-helpers.ts';
import { storeUnaddressedMessage } from './send-thread-run-helpers.ts';

export interface ThreadBranchDeps {
  attachments: AttachmentRepositoryPort;
  users: UserRepository;
  actors: ActorDirectoryPort;
  layout: HostFsLayoutPort;
  sendMessage: SendThreadMessageUseCase;
}

export function sendGroupBranch(
  deps: ThreadBranchDeps,
  request: SendThreadRunRequest,
  thread: ThreadRecord,
  resolution: ResponderResolution,
): Promise<AcceptedRunResponse> {
  return sendGroupThread(
    {
      attachments: deps.attachments,
      users: deps.users,
      actors: deps.actors,
      layout: deps.layout,
      sendMessage: deps.sendMessage,
    },
    request,
    thread,
    resolution.message === undefined ? resolution.agentIds : [],
    resolution.message,
  );
}

export function sendUnaddressedBranch(
  deps: Pick<ThreadBranchDeps, 'users' | 'actors' | 'sendMessage'>,
  request: SendThreadRunRequest,
  thread: ThreadRecord,
  message: string | undefined,
): Promise<AcceptedRunResponse> {
  return storeUnaddressedMessage(
    { sendMessage: deps.sendMessage, users: deps.users, actors: deps.actors },
    request,
    thread,
    message,
  );
}
