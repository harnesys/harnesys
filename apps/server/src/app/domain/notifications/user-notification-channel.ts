import type { NotificationChannel } from '@harnesys/contracts';

export type UserNotificationChannelSource = 'core' | 'addon';

export interface UserNotificationChannelDescriptor extends NotificationChannel {
  source: UserNotificationChannelSource;
  addonId: string | null;
}
