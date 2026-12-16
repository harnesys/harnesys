import type { UserNotificationChannelDescriptor } from './user-notification-channel.ts';

export abstract class UserNotificationChannelCatalogPort {
  abstract list(orgId: string): Promise<UserNotificationChannelDescriptor[]>;
}
