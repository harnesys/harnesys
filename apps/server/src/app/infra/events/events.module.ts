import { Module } from '@harnesys/brix';
import { DynamicEventCatalogPort } from '../../domain/events/dynamic-event-catalog.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import { ApprovalModule } from '../approvals/approval.module.ts';
import { AppsModule } from '../apps/apps.module.ts';
import { IssueInfraModule } from '../issues/issue.module.ts';
import { SourceWatchModule } from '../source/source-watch.module.ts';
import { SourceWatchBusBridge } from '../source/source-watch-bus-bridge.ts';
import { ThreadModule } from '../thread/thread.module.ts';
import { AccountEventsBridge } from './account-events-bridge.ts';
import { ApprovalEventsBridge } from './approval-events-bridge.ts';
import { InMemoryDynamicEventCatalog } from './dynamic-event-catalog.adapter.ts';
import { InProcessEventBus } from './host-event-bus.adapter.ts';
import { IssueEventsBridge } from './issue-events-bridge.ts';
import { ThreadRunEventsBridge } from './thread-run-events-bridge.ts';

@Module({
  global: true,
  imports: [AppsModule, ThreadModule, IssueInfraModule, ApprovalModule, SourceWatchModule],
  providers: [
    { provide: EventBusPort, useClass: InProcessEventBus },
    { provide: DynamicEventCatalogPort, useClass: InMemoryDynamicEventCatalog },
    ThreadRunEventsBridge,
    AccountEventsBridge,
    IssueEventsBridge,
    ApprovalEventsBridge,
    SourceWatchBusBridge,
  ],
  exports: [EventBusPort, DynamicEventCatalogPort],
})
export class EventsModule {}
