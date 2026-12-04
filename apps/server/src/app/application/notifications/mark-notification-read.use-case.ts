import { Injectable } from '@harnesys/brix';
import { NotificationNotFound } from '../../domain/notifications/notification.error.ts';
import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';

export interface MarkNotificationReadInput {
  orgId: string;
  id: string;
}

@Injectable()
export class MarkNotificationReadUseCase {
  constructor(private readonly store: NotificationStorePort) {}

  async execute(input: MarkNotificationReadInput): Promise<NotificationRecord> {
    const record = await this.store.markRead(input.orgId, input.id);
    if (record === null) {
      throw new NotificationNotFound(input.id);
    }
    return record;
  }
}
