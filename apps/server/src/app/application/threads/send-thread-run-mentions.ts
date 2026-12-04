import type { SendThreadRunBody } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import type { RunStartAttribution } from './run-attribution.ts';
import { appUserAuthor } from './send-thread-run-helpers.ts';
import type { ThreadMentionNotifier } from './thread-mention.notifier.ts';

export async function notifyRunMentions(
  deps: {
    users: UserRepository;
    actors: ActorDirectoryPort;
    mentions: ThreadMentionNotifier;
  },
  request: {
    orgId: string;
    body: SendThreadRunBody;
    attribution: RunStartAttribution;
  },
  thread: { id: string; title: string },
  runId: string,
): Promise<void> {
  const mentioned = request.body.mentionedActorIds ?? [];
  if (mentioned.length === 0) {
    return;
  }
  const author = await appUserAuthor(deps, request.orgId, request.attribution.startedByUserId);
  await deps.mentions.notify({
    orgId: request.orgId,
    thread,
    messageId: `${thread.id}:run:${runId}`,
    mentionedActorIds: mentioned,
    authorName: author?.displayName ?? 'Someone',
    text: request.body.text ?? '',
  });
}
