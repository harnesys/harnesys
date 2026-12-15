import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { ApprovalUseCaseModule } from '../approvals/approval.use-case.module.ts';
import { DeleteInboxNotificationUseCase } from './delete-inbox-notification.use-case.ts';
import { InboxService } from './inbox.service.ts';
import { ListInboxUseCase } from './list-inbox.use-case.ts';
import { ListNotificationsUseCase } from './list-notifications.use-case.ts';
import { MarkAllInboxReadUseCase } from './mark-all-inbox-read.use-case.ts';
import { MarkInboxReadUseCase } from './mark-inbox-read.use-case.ts';
import { MarkNotificationReadUseCase } from './mark-notification-read.use-case.ts';
import { NotificationService } from './notification.service.ts';
import { NotificationTargetResolver } from './notification-target.resolver.ts';

const useCases = [
  ListNotificationsUseCase,
  MarkNotificationReadUseCase,
  ListInboxUseCase,
  MarkInboxReadUseCase,
  MarkAllInboxReadUseCase,
  DeleteInboxNotificationUseCase,
];
const services = [NotificationService, NotificationTargetResolver, InboxService];

@Module({
  imports: [ActorUseCaseModule, ApprovalUseCaseModule],
  providers: [...services, ...useCases],
  exports: [...services, ...useCases],
})
export class NotificationsUseCaseModule {}
