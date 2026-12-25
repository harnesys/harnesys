import { Module } from '@harnesys/brix';
import { FeedDeliveryService } from '../../application/feeds/feed-delivery.service.ts';
import { FeedsUseCaseModule } from '../../application/feeds/feeds.use-case.module.ts';
import { NotificationsUseCaseModule } from '../../application/notifications/notifications-use-case.module.ts';
import { FeedAttachmentStoragePort } from '../../domain/feeds/feed-attachment-storage.port.ts';
import { FeedDeliveryPort } from '../../domain/feeds/feed-delivery.port.ts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { ApprovalModule } from '../approvals/approval.module.ts';
import { EscalationInfraModule } from '../escalation/escalation.module.ts';
import { EvalInfraModule } from '../eval/eval.module.ts';
import { EventsWatchModule } from '../events-watch/events-watch.module.ts';
import { FleetHubModule } from '../fleet-hub/fleet-hub.module.ts';
import { HostsModule } from '../hosts/hosts.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { FeedAttachmentStorageAdapter } from './feed-attachment-storage.adapter.ts';
import { FeedEventsBridge } from './feed-events.bridge.ts';
import { FeedNotifierAdapter } from './feed-notifier.adapter.ts';
import { FeedStoreAdapter } from './feed-store.adapter.ts';

@Module({
  global: true,
  imports: [
    EventsWatchModule,
    FeedsUseCaseModule,
    NotificationsUseCaseModule,
    ApprovalModule,
    EscalationInfraModule,
    EvalInfraModule,
    HostsModule,
    FleetHubModule,
    MachineHomeModule,
  ],
  providers: [
    { provide: FeedStorePort, useClass: FeedStoreAdapter },
    { provide: FeedAttachmentStoragePort, useClass: FeedAttachmentStorageAdapter },
    { provide: FeedNotifierPort, useClass: FeedNotifierAdapter },
    { provide: FeedDeliveryPort, useClass: FeedDeliveryService },
    FeedEventsBridge,
  ],
  exports: [
    FeedStorePort,
    FeedAttachmentStoragePort,
    FeedNotifierPort,
    FeedDeliveryPort,
    FeedEventsBridge,
  ],
})
export class FeedsInfraModule {}
