import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import type { EventsWatchSourceChangeFrame } from '@harnesys/studio-shared';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';

@Injectable()
export class SourceWatchBusBridge implements ModuleInitHook, ModuleDestroyHook {
  private readonly logger: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly sourceWatchEvents: SourceWatchEventsPort,
    private readonly bus: EventBusPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('source-watch-bus-bridge');
  }

  onModuleInit(): void {
    this.unsubscribe = this.sourceWatchEvents.subscribe((frame) => this.publish(frame));
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private publish(frame: EventsWatchSourceChangeFrame): void {
    try {
      this.bus.publish(frame.orgId, 'platform:sources:changed', {
        orgId: frame.orgId,
        sourceId: frame.sourceId,
        kind: frame.event.kind,
        fileKind: frame.event.fileKind ?? null,
        changedPath: frame.event.changedPath ?? null,
      });
    } catch (error) {
      this.logger.warn({ err: error, orgId: frame.orgId }, 'source watch bridge failed');
    }
  }
}
