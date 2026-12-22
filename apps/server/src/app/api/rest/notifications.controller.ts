import { Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type {
  NotificationChannelListResponse,
  NotificationListResponse,
} from '@harnesys/contracts';
import { z } from 'zod';
import { ListNotificationsUseCase } from '../../application/notifications/list-notifications.use-case.ts';
import { MarkNotificationReadUseCase } from '../../application/notifications/mark-notification-read.use-case.ts';
import { NotificationChannelCatalogPort } from '../../domain/addons/ports/notification-channel-catalog.port.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

const NotificationListQuerySchema = z.object({
  unread: z.enum(['true', 'false']).optional(),
  archived: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().positive().max(500).optional(),
});
type NotificationListQuery = z.infer<typeof NotificationListQuerySchema>;

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/notifications')
export class NotificationsController {
  constructor(
    private readonly listNotifications: ListNotificationsUseCase,
    private readonly markRead: MarkNotificationReadUseCase,
  ) {}

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Query(NotificationListQuerySchema) query: NotificationListQuery,
  ): Promise<NotificationListResponse> {
    return await this.listNotifications.execute({
      orgId,
      filter: {
        ...(query.unread === undefined ? {} : { unread: query.unread === 'true' }),
        archived: query.archived === 'true',
        ...(query.limit === undefined ? {} : { limit: query.limit }),
      },
    });
  }

  @Post(':id/read')
  @HttpCode(204)
  async markNotificationRead(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
  ): Promise<void> {
    await this.markRead.execute({ orgId, id });
  }
}

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/notification-channels')
export class NotificationChannelsController {
  constructor(private readonly channelCatalog: NotificationChannelCatalogPort) {}

  @Get()
  async list(@Param('orgId') orgId: string): Promise<NotificationChannelListResponse> {
    return { items: await this.channelCatalog.channels(orgId) };
  }
}
