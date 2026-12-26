import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  NotificationField,
  NotificationKind,
  NotificationSourceKind,
} from '@harnesys/contracts';
import {
  INBOX_CHANNEL,
  NOTIFICATION_FANOUT_MAX_RECIPIENTS,
  type NotificationAppendResult,
  type NotificationRecord,
} from '../../domain/notifications/notification.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { NotificationStorePort } from '../../domain/notifications/notification-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { currentTransactionScope } from '../../domain/persistence/transaction-context.ts';

export interface NotificationWriteInput {
  orgId: string;
  kind: NotificationKind;
  sourceKind: NotificationSourceKind;
  sourceId: string;
  title: string;
  text: string;
  fields?: NotificationField[];
  instanceId?: string | null;
  channel?: string;
  dedupeKey?: string;
}

export interface NotificationFanOutInput extends NotificationWriteInput {
  recipientActorIds: readonly string[];
  fieldsForActor?: (actorId: string) => NotificationField[];
}

export interface NotificationFanOutResult {
  delivered: number;
  duplicates: number;
  failed: number;
  truncated: boolean;
  orgNotice: boolean;
  notificationIds: string[];
}

@Injectable()
export class NotificationService {
  private readonly logger: Logger;

  constructor(
    private readonly store: NotificationStorePort,
    private readonly events: NotificationEventsPort,
    @Inject(Logger) logger: Logger,
    private readonly transactions: OrgTransactionPort,
    private readonly deliveryEnqueuer: NotificationDeliveryEnqueuerPort,
  ) {
    this.logger = logger.child('notifications');
  }

  async notify(input: NotificationFanOutInput): Promise<NotificationFanOutResult> {
    const recipients = [...new Set(input.recipientActorIds)];
    const truncated = recipients.length > NOTIFICATION_FANOUT_MAX_RECIPIENTS;
    const selected = truncated
      ? recipients.slice(0, NOTIFICATION_FANOUT_MAX_RECIPIENTS)
      : recipients;
    if (truncated) {
      this.logger.warn(
        {
          orgId: input.orgId,
          kind: input.kind,
          sourceId: input.sourceId,
          requested: recipients.length,
          delivered: selected.length,
        },
        'notification.fanout.truncated',
      );
    }
    if (selected.length === 0) {
      return await this.appendNotice(input, truncated);
    }
    const result: NotificationFanOutResult = {
      delivered: 0,
      duplicates: 0,
      failed: 0,
      truncated,
      orgNotice: false,
      notificationIds: [],
    };
    for (const actorId of selected) {
      const dedupeKey = input.dedupeKey ?? `${input.kind}:${input.sourceId}:${actorId}`;
      if (currentTransactionScope()?.orgId === input.orgId) {
        await this.writeJoined(input, actorId, dedupeKey, result);
        continue;
      }
      try {
        const appended = await this.transactions.runInTransaction(
          input.orgId,
          async () => {
            const stored = await this.appendRecipient(input, actorId, dedupeKey);
            if (stored.created && stored.record.recipientActorId !== null) {
              await this.deliveryEnqueuer.enqueue(input.orgId, stored.record);
            }
            return stored;
          },
          'notification append',
        );
        this.recordAppend(input, actorId, dedupeKey, appended, result);
      } catch (error) {
        result.failed += 1;
        this.logWriteFailure(input, actorId, error);
      }
    }
    return result;
  }

  private async writeJoined(
    input: NotificationFanOutInput,
    actorId: string,
    dedupeKey: string,
    result: NotificationFanOutResult,
  ): Promise<void> {
    let appended: NotificationAppendResult;
    try {
      appended = await this.appendRecipient(input, actorId, dedupeKey);
    } catch (error) {
      result.failed += 1;
      this.logWriteFailure(input, actorId, error);
      return;
    }
    if (appended.created && appended.record.recipientActorId !== null) {
      await this.deliveryEnqueuer.enqueue(input.orgId, appended.record);
    }
    this.recordAppend(input, actorId, dedupeKey, appended, result);
  }

  private async appendRecipient(
    input: NotificationFanOutInput,
    actorId: string,
    dedupeKey: string,
  ): Promise<NotificationAppendResult> {
    const fields = input.fieldsForActor?.(actorId) ?? input.fields ?? [];
    return await this.store.append(input.orgId, {
      channel: input.channel ?? INBOX_CHANNEL,
      title: input.title,
      text: input.text,
      fields,
      instanceId: input.instanceId ?? null,
      recipientActorId: actorId,
      kind: input.kind,
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      dedupeKey,
    });
  }

  private recordAppend(
    input: NotificationFanOutInput,
    actorId: string,
    dedupeKey: string,
    appended: NotificationAppendResult,
    result: NotificationFanOutResult,
  ): void {
    result.notificationIds.push(appended.record.id);
    if (appended.created) {
      result.delivered += 1;
      this.emit(input.orgId, appended.record);
    } else {
      result.duplicates += 1;
      this.logger.info(
        { orgId: input.orgId, kind: input.kind, sourceId: input.sourceId, actorId, dedupeKey },
        'notification.dedupe',
      );
    }
  }

  private logWriteFailure(input: NotificationFanOutInput, actorId: string, error: unknown): void {
    this.logger.warn(
      {
        orgId: input.orgId,
        kind: input.kind,
        sourceId: input.sourceId,
        actorId,
        error: error instanceof Error ? error.message : String(error),
      },
      'notification.write.failed',
    );
  }

  private async appendNotice(
    input: NotificationWriteInput,
    truncated: boolean,
  ): Promise<NotificationFanOutResult> {
    const result: NotificationFanOutResult = {
      delivered: 0,
      duplicates: 0,
      failed: 0,
      truncated,
      orgNotice: true,
      notificationIds: [],
    };
    if (currentTransactionScope()?.orgId === input.orgId) {
      await this.writeNoticeJoined(input, result);
      return result;
    }
    try {
      const appended = await this.transactions.runInTransaction(
        input.orgId,
        async () => {
          const stored = await this.appendNoticeRecord(input);
          if (stored.created) {
            await this.deliveryEnqueuer.enqueue(input.orgId, stored.record);
          }
          return stored;
        },
        'notification append',
      );
      this.recordNotice(input.orgId, appended, result);
    } catch (error) {
      result.failed = 1;
      this.logNoticeWriteFailure(input, error);
    }
    return result;
  }

  private async writeNoticeJoined(
    input: NotificationWriteInput,
    result: NotificationFanOutResult,
  ): Promise<void> {
    let appended: NotificationAppendResult;
    try {
      appended = await this.appendNoticeRecord(input);
    } catch (error) {
      result.failed = 1;
      this.logNoticeWriteFailure(input, error);
      return;
    }
    if (appended.created) {
      await this.deliveryEnqueuer.enqueue(input.orgId, appended.record);
    }
    this.recordNotice(input.orgId, appended, result);
  }

  private async appendNoticeRecord(
    input: NotificationWriteInput,
  ): Promise<NotificationAppendResult> {
    return await this.store.append(input.orgId, {
      channel: input.channel ?? INBOX_CHANNEL,
      title: input.title,
      text: input.text,
      fields: input.fields ?? [],
      instanceId: input.instanceId ?? null,
      recipientActorId: null,
      kind: input.kind,
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      dedupeKey: null,
    });
  }

  private recordNotice(
    orgId: string,
    appended: NotificationAppendResult,
    result: NotificationFanOutResult,
  ): void {
    result.notificationIds.push(appended.record.id);
    if (appended.created) {
      result.delivered = 1;
      this.emit(orgId, appended.record);
    } else {
      result.duplicates = 1;
    }
  }

  private logNoticeWriteFailure(input: NotificationWriteInput, error: unknown): void {
    this.logger.warn(
      {
        orgId: input.orgId,
        kind: input.kind,
        sourceId: input.sourceId,
        error: error instanceof Error ? error.message : String(error),
      },
      'notification.write.failed',
    );
  }

  private emit(orgId: string, notification: NotificationRecord): void {
    this.afterCommit(orgId, () => {
      try {
        this.events.emit(orgId, { type: 'created', notification });
      } catch (error) {
        this.logger.warn(
          { orgId, notificationId: notification.id, error: String(error) },
          'notification.event.emit.failed',
        );
      }
    });
  }

  private afterCommit(orgId: string, work: () => void): void {
    if (currentTransactionScope()?.orgId === orgId) {
      this.transactions.afterCommit(orgId, work);
      return;
    }
    work();
  }
}
