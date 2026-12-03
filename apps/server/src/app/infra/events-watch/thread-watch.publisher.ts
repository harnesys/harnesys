import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  EventsWatchThreadErrorFrame,
  EventsWatchThreadEventsFrame,
  EventsWatchThreadFilesChangedFrame,
  EventsWatchThreadLogChangedFrame,
} from '@harnesys/studio-shared';
import { ThreadAudienceResolver } from '../../application/threads/thread-audience.resolver.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import type { ThreadRunEvent } from '../../domain/thread/thread-events.port.ts';

@Injectable()
export class ThreadWatchPublisher {
  private readonly chains = new Map<string, Promise<void>>();
  private readonly logger: Logger;

  constructor(
    private readonly hub: EventsWatchHubPort,
    private readonly audience: ThreadAudienceResolver,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('thread-watch');
  }

  queue(orgId: string, event: ThreadRunEvent): void {
    const previous = this.chains.get(orgId) ?? Promise.resolve();
    const next = previous.then(async () => {
      const resolved = await this.audience.resolve(orgId, event.threadId);
      if (resolved === null) {
        this.logger.warn(
          { orgId, threadId: event.threadId, type: event.type },
          'sse.frame.dropped',
        );
        return;
      }
      this.publish(orgId, event, resolved);
    });
    const tail = next.catch((error: unknown) => {
      this.logger.warn(
        { orgId, threadId: event.threadId, type: event.type, error },
        'thread frame publish failed; the thread state is unchanged',
      );
    });
    this.chains.set(orgId, tail);
    void tail.then(() => {
      if (this.chains.get(orgId) === tail) {
        this.chains.delete(orgId);
      }
    });
  }

  destroy(): void {
    this.chains.clear();
  }

  private publish(orgId: string, event: ThreadRunEvent, audience: EventsWatchAudience): void {
    if (event.type === 'events') {
      const frame: EventsWatchThreadEventsFrame = {
        orgId,
        threadId: event.threadId,
        events: event.events,
      };
      this.hub.publish(orgId, 'thread-events', frame, audience);
      return;
    }
    if (event.type === 'log-changed') {
      const frame: EventsWatchThreadLogChangedFrame = {
        orgId,
        threadId: event.threadId,
        deletions: event.deletions,
        serverMax: event.serverMax,
      };
      this.hub.publish(orgId, 'thread-log-changed', frame, audience);
      return;
    }
    if (event.type === 'files-changed') {
      const frame: EventsWatchThreadFilesChangedFrame = {
        orgId,
        threadId: event.threadId,
        roots: event.roots,
      };
      this.hub.publish(orgId, 'thread-files-changed', frame, audience);
      return;
    }
    const frame: EventsWatchThreadErrorFrame = { orgId, event };
    this.hub.publish(orgId, 'thread-error', frame, audience);
  }
}
