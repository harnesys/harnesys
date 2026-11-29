import { Module } from '@harnesys/brix';
import { ListNotificationsUseCase } from './list-notifications.use-case.ts';
import { MarkNotificationReadUseCase } from './mark-notification-read.use-case.ts';

const useCases = [ListNotificationsUseCase, MarkNotificationReadUseCase];

@Module({
  providers: [...useCases],
  exports: [...useCases],
})
export class NotificationsUseCaseModule {}
