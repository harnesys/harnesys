import { Module } from '@harnesys/brix';
import { ApprovalNotificationDeliveryPort } from '../../domain/notifications/approval-notification-delivery.port.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { ApprovalUseCaseModule } from '../approvals/approval.use-case.module.ts';
import { SkillsUseCaseModule } from '../skills/skills.use-case.module.ts';
import { DeleteInboxNotificationUseCase } from './delete-inbox-notification.use-case.ts';
import { GetNotificationSettingsUseCase } from './get-notification-settings.use-case.ts';
import { InboxService } from './inbox.service.ts';
import { ListInboxUseCase } from './list-inbox.use-case.ts';
import { ListNotificationsUseCase } from './list-notifications.use-case.ts';
import { MarkAllInboxReadUseCase } from './mark-all-inbox-read.use-case.ts';
import { MarkInboxReadUseCase } from './mark-inbox-read.use-case.ts';
import { MarkNotificationReadUseCase } from './mark-notification-read.use-case.ts';
import { NotificationService } from './notification.service.ts';
import { NotificationDeliveryService } from './notification-delivery.service.ts';
import { NotificationTargetResolver } from './notification-target.resolver.ts';
import { NotificationUnreadService } from './notification-unread.service.ts';
import { ProcessNotificationDeliveriesUseCase } from './process-notification-deliveries.use-case.ts';
import { RegisterPushSubscriptionUseCase } from './register-push-subscription.use-case.ts';
import { RotatePushSubscriptionUseCase } from './rotate-push-subscription.use-case.ts';
import { SendTestPushUseCase } from './send-test-push.use-case.ts';
import { SetInboxApprovalArchiveUseCase } from './set-inbox-approval-archive.use-case.ts';
import { SetInboxNotificationArchiveUseCase } from './set-inbox-notification-archive.use-case.ts';
import { UnregisterPushSubscriptionUseCase } from './unregister-push-subscription.use-case.ts';
import { UpdateNotificationChannelUseCase } from './update-notification-channel.use-case.ts';

const useCases = [
  ListNotificationsUseCase,
  MarkNotificationReadUseCase,
  ListInboxUseCase,
  MarkInboxReadUseCase,
  MarkAllInboxReadUseCase,
  DeleteInboxNotificationUseCase,
  SetInboxNotificationArchiveUseCase,
  SetInboxApprovalArchiveUseCase,
  ProcessNotificationDeliveriesUseCase,
  GetNotificationSettingsUseCase,
  UpdateNotificationChannelUseCase,
  RegisterPushSubscriptionUseCase,
  RotatePushSubscriptionUseCase,
  UnregisterPushSubscriptionUseCase,
  SendTestPushUseCase,
];
const services = [
  NotificationService,
  NotificationTargetResolver,
  InboxService,
  NotificationDeliveryService,
  NotificationUnreadService,
];

@Module({
  imports: [ActorUseCaseModule, ApprovalUseCaseModule, SkillsUseCaseModule],
  providers: [
    ...services,
    ...useCases,
    {
      provide: NotificationDeliveryEnqueuerPort,
      useFactory: (service: NotificationDeliveryService) => service,
      inject: [NotificationDeliveryService],
    },
    {
      provide: ApprovalNotificationDeliveryPort,
      useFactory: (service: NotificationDeliveryService) => service,
      inject: [NotificationDeliveryService],
    },
  ],
  exports: [
    ...services,
    ...useCases,
    NotificationDeliveryEnqueuerPort,
    ApprovalNotificationDeliveryPort,
  ],
})
export class NotificationsUseCaseModule {}
