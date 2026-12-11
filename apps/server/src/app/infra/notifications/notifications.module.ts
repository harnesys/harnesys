import { Module } from '@harnesys/brix';
import { InboxToolPort } from 'harnesys';
import { ActorUseCaseModule } from '../../application/actors/actor.use-case.module.ts';
import { NotificationsUseCaseModule } from '../../application/notifications/notifications-use-case.module.ts';
import { SourceUseCaseModule } from '../../application/source/source.use-case.module.ts';
import { NotificationChannelCatalogPort } from '../../domain/addons/ports/notification-channel-catalog.port.ts';
import { NotificationDispatchPort } from '../../domain/addons/ports/notification-dispatch.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { AddonFamiliesModule } from '../addons/families/families.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { NotificationStore } from '../org-sqlite/notification.store.ts';
import { InboxToolAdapter } from './inbox-tool.adapter.ts';
import { NotificationChannelCatalogAdapter } from './notification-channel-catalog.adapter.ts';
import { NotificationDispatchAdapter } from './notification-dispatch.adapter.ts';
import { NotificationEventsAdapter } from './notification-events.adapter.ts';

@Module({
  global: true,
  imports: [
    AddonFamiliesModule,
    MachineHomeModule,
    ActorUseCaseModule,
    NotificationsUseCaseModule,
    SourceUseCaseModule,
  ],
  providers: [
    { provide: NotificationStorePort, useClass: NotificationStore },
    { provide: NotificationEventsPort, useClass: NotificationEventsAdapter },
    { provide: NotificationDispatchPort, useClass: NotificationDispatchAdapter },
    { provide: NotificationChannelCatalogPort, useClass: NotificationChannelCatalogAdapter },
    { provide: InboxToolPort, useClass: InboxToolAdapter },
  ],
  exports: [
    NotificationStorePort,
    NotificationEventsPort,
    NotificationDispatchPort,
    NotificationChannelCatalogPort,
    InboxToolPort,
  ],
})
export class NotificationsInfraModule {}
