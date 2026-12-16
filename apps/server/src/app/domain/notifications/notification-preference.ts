import type { NotificationKind } from '@harnesys/contracts';

export interface NotificationPreferenceRecord {
  orgId: string;
  actorId: string;
  channel: string;
  enabledKinds: NotificationKind[];
  config: Record<string, string>;
  updatedAt: string;
}

export interface NotificationPreferenceUpsertInput {
  channel: string;
  enabledKinds: readonly NotificationKind[];
  config: Readonly<Record<string, string>>;
}
