import type { NotificationChannel } from '@harnesys/contracts';

export interface NotificationChannelDescriptor extends NotificationChannel {
  addonId: string;
}

export abstract class NotificationChannelCatalogPort {
  abstract channels(orgId: string): Promise<NotificationChannelDescriptor[]>;
}
