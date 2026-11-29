import { Injectable, NotFoundException } from '@harnesys/brix';
import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';

export interface MarkNotificationReadInput {
  orgId: string;
  id: string;
}

@Injectable()
export class MarkNotificationReadUseCase {
  constructor(private readonly store: NotificationStorePort) {}

  execute(input: MarkNotificationReadInput): NotificationRecord {
    const record = this.store.markRead(input.orgId, input.id);
    if (record === null) {
      throw new NotFoundException(`Notification not found: ${input.id}`);
    }
    return record;
  }
}
