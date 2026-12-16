import { Module } from '@harnesys/brix';
import { InboxToolPort } from 'harnesys';
import { ActorUseCaseModule } from '../../application/actors/actor.use-case.module.ts';
import { ApprovalUseCaseModule } from '../../application/approvals/approval.use-case.module.ts';
import { NotificationsUseCaseModule } from '../../application/notifications/notifications-use-case.module.ts';
import { SourceUseCaseModule } from '../../application/source/source.use-case.module.ts';
import { NotificationChannelCatalogPort } from '../../domain/addons/ports/notification-channel-catalog.port.ts';
import { NotificationDispatchPort } from '../../domain/addons/ports/notification-dispatch.port.ts';
import { NotificationDeliveryQueuePort } from '../../domain/notifications/notification-delivery-queue.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { PushSenderPort } from '../../domain/notifications/push-sender.port.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { UserNotificationChannelCatalogPort } from '../../domain/notifications/user-notification-channel-catalog.port.ts';
import { UserNotificationChannelDeliveryPort } from '../../domain/notifications/user-notification-channel-delivery.port.ts';
import { AddonFamiliesModule } from '../addons/families/families.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { NotificationStore } from '../org-sqlite/notification.store.ts';
import { ApprovalNotificationBridge } from './approval-notification.bridge.ts';
import { InboxToolAdapter } from './inbox-tool.adapter.ts';
import { NotificationChannelCatalogAdapter } from './notification-channel-catalog.adapter.ts';
import { NotificationDeliveryQueueStore } from './notification-delivery-queue.store.ts';
import { NotificationDeliveryWorkerAdapter } from './notification-delivery-worker.adapter.ts';
import { NotificationDispatchAdapter } from './notification-dispatch.adapter.ts';
import { NotificationEventsAdapter } from './notification-events.adapter.ts';
import { NotificationPreferenceStore } from './notification-preference.store.ts';
import { PushSenderAdapter } from './push-sender.adapter.ts';
import { PushSubscriptionStore } from './push-subscription.store.ts';
import { PushVapidKeyManager } from './push-vapid-key-manager.ts';
import { UserNotificationChannelCatalogAdapter } from './user-notification-channel-catalog.adapter.ts';
import { UserNotificationChannelDeliveryAdapter } from './user-notification-channel-delivery.adapter.ts';

@Module({
  global: true,
  imports: [
    AddonFamiliesModule,
    MachineHomeModule,
    ActorUseCaseModule,
    ApprovalUseCaseModule,
    NotificationsUseCaseModule,
    SourceUseCaseModule,
  ],
  providers: [
    { provide: NotificationStorePort, useClass: NotificationStore },
    { provide: NotificationEventsPort, useClass: NotificationEventsAdapter },
    { provide: NotificationDispatchPort, useClass: NotificationDispatchAdapter },
    { provide: NotificationChannelCatalogPort, useClass: NotificationChannelCatalogAdapter },
    { provide: InboxToolPort, useClass: InboxToolAdapter },
    { provide: NotificationPreferenceStorePort, useClass: NotificationPreferenceStore },
    { provide: PushSubscriptionStorePort, useClass: PushSubscriptionStore },
    { provide: NotificationDeliveryQueuePort, useClass: NotificationDeliveryQueueStore },
    {
      provide: UserNotificationChannelCatalogPort,
      useClass: UserNotificationChannelCatalogAdapter,
    },
    {
      provide: UserNotificationChannelDeliveryPort,
      useClass: UserNotificationChannelDeliveryAdapter,
    },
    PushVapidKeyManager,
    { provide: PushSenderPort, useClass: PushSenderAdapter },
    NotificationDeliveryWorkerAdapter,
    ApprovalNotificationBridge,
  ],
  exports: [
    NotificationStorePort,
    NotificationEventsPort,
    NotificationDispatchPort,
    NotificationChannelCatalogPort,
    InboxToolPort,
    NotificationPreferenceStorePort,
    PushSubscriptionStorePort,
    NotificationDeliveryQueuePort,
    UserNotificationChannelCatalogPort,
    UserNotificationChannelDeliveryPort,
    PushSenderPort,
  ],
})
export class NotificationsInfraModule {}
