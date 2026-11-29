import { Module } from '@harnesys/brix';
import { NotificationChannelCatalogPort } from '../../domain/addons/ports/notification-channel-catalog.port.ts';
import { NotificationDispatchPort } from '../../domain/addons/ports/notification-dispatch.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { AddonFamiliesModule } from '../addons/families/families.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { NotificationStore } from '../org-sqlite/notification.store.ts';
import { NotificationChannelCatalogAdapter } from './notification-channel-catalog.adapter.ts';
import { NotificationDispatchAdapter } from './notification-dispatch.adapter.ts';
import { NotificationEventsAdapter } from './notification-events.adapter.ts';

@Module({
  global: true,
  imports: [AddonFamiliesModule, MachineHomeModule],
  providers: [
    { provide: NotificationStorePort, useClass: NotificationStore },
    { provide: NotificationEventsPort, useClass: NotificationEventsAdapter },
    { provide: NotificationDispatchPort, useClass: NotificationDispatchAdapter },
    { provide: NotificationChannelCatalogPort, useClass: NotificationChannelCatalogAdapter },
  ],
  exports: [
    NotificationStorePort,
    NotificationEventsPort,
    NotificationDispatchPort,
    NotificationChannelCatalogPort,
  ],
})
export class NotificationsInfraModule {}
