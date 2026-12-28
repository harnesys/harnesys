import type {
  NotificationPreferenceRecord,
  NotificationPreferenceUpsertInput,
} from './notification-preference.ts';

export abstract class NotificationPreferenceStorePort {
  abstract get(
    orgId: string,
    actorId: string,
    channel: string,
  ): Promise<NotificationPreferenceRecord | null>;

  abstract listForActor(orgId: string, actorId: string): Promise<NotificationPreferenceRecord[]>;

  abstract upsert(
    orgId: string,
    actorId: string,
    input: NotificationPreferenceUpsertInput,
  ): Promise<NotificationPreferenceRecord>;

  abstract insertIfAbsent(
    orgId: string,
    actorId: string,
    input: NotificationPreferenceUpsertInput,
  ): Promise<void>;

  abstract deleteByActor(orgId: string, actorId: string): Promise<number>;
}
