import { Inject, Injectable, Logger } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { NotificationService } from '../notifications/notification.service.ts';

const MESSAGE_PREVIEW_LIMIT = 400;

export interface ThreadMentionNotice {
  orgId: string;
  thread: Pick<ThreadRecord, 'id' | 'title'>;
  messageId: string;
  mentionedActorIds: readonly string[];
  authorName: string;
  text: string;
}

@Injectable()
export class ThreadMentionNotifier {
  private readonly logger: Logger;

  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly notifications: NotificationService,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('thread-mentions');
  }

  async notify(input: ThreadMentionNotice): Promise<void> {
    const recipients: string[] = [];
    for (const actorId of [...new Set(input.mentionedActorIds)]) {
      const actor = await this.actors.findById(input.orgId, actorId);
      if (actor?.kind === 'user' && actor.status === 'active') {
        recipients.push(actor.id);
      }
    }
    if (recipients.length === 0) {
      return;
    }
    const text = input.text.trim();
    const preview =
      text.length > MESSAGE_PREVIEW_LIMIT ? `${text.slice(0, MESSAGE_PREVIEW_LIMIT)}…` : text;
    for (const actorId of recipients) {
      try {
        await this.notifications.notify({
          orgId: input.orgId,
          kind: 'mention',
          sourceKind: 'thread',
          sourceId: input.thread.id,
          dedupeKey: `mention:${input.messageId}:${actorId}`,
          title: `${input.authorName} mentioned you in “${input.thread.title}”`,
          text: preview || 'Open the thread to read the message.',
          fields: [
            { label: 'Thread', value: input.thread.title, href: `/threads/${input.thread.id}` },
            { label: 'From', value: input.authorName },
          ],
          recipientActorIds: [actorId],
        });
      } catch (error) {
        this.logger.warn(
          {
            orgId: input.orgId,
            threadId: input.thread.id,
            actorId,
            messageId: input.messageId,
            error: error instanceof Error ? error.message : String(error),
          },
          'thread mention notification failed',
        );
      }
    }
  }
}
