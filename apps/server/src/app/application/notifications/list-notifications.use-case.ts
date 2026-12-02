import { Injectable } from '@harnesys/brix';
import type { NotificationListResponse } from '@harnesys/contracts';
import type { NotificationListFilter } from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';

export interface ListNotificationsInput {
  orgId: string;
  filter?: NotificationListFilter;
}

@Injectable()
export class ListNotificationsUseCase {
  constructor(private readonly store: NotificationStorePort) {}

  async execute(input: ListNotificationsInput): Promise<NotificationListResponse> {
    return {
      items: await this.store.list(input.orgId, input.filter),
      unread: await this.store.unreadCount(input.orgId),
    };
  }
}
