import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@harnesys/brix';
import type {
  NotificationSettingsResponse,
  PushTestBody,
  PushTestResponse,
  RegisterPushSubscriptionBody,
  RegisterPushSubscriptionResponse,
  UnregisterPushSubscriptionBody,
  UpdateUserNotificationChannelBody,
  UserNotificationChannel,
} from '@harnesys/contracts';
import {
  PushTestBodySchema,
  RegisterPushSubscriptionBodySchema,
  UnregisterPushSubscriptionBodySchema,
  UpdateUserNotificationChannelBodySchema,
} from '@harnesys/contracts';
import { GetNotificationSettingsUseCase } from '../../application/notifications/get-notification-settings.use-case.ts';
import { RegisterPushSubscriptionUseCase } from '../../application/notifications/register-push-subscription.use-case.ts';
import { SendTestPushUseCase } from '../../application/notifications/send-test-push.use-case.ts';
import { UnregisterPushSubscriptionUseCase } from '../../application/notifications/unregister-push-subscription.use-case.ts';
import { UpdateNotificationChannelUseCase } from '../../application/notifications/update-notification-channel.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/notifications')
export class NotificationSettingsController {
  constructor(
    private readonly getSettings: GetNotificationSettingsUseCase,
    private readonly updateChannel: UpdateNotificationChannelUseCase,
    private readonly registerPush: RegisterPushSubscriptionUseCase,
    private readonly unregisterPush: UnregisterPushSubscriptionUseCase,
    private readonly sendTestPush: SendTestPushUseCase,
  ) {}

  @Get('settings')
  settings(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<NotificationSettingsResponse> {
    return this.getSettings.execute({ principal, orgId });
  }

  @Put('settings/channels/:kind')
  updateChannelSettings(
    @Param('orgId') orgId: string,
    @Param('kind') kind: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateUserNotificationChannelBodySchema) body: UpdateUserNotificationChannelBody,
  ): Promise<UserNotificationChannel> {
    return this.updateChannel.execute({ principal, orgId, kind, body });
  }

  @Post('push/subscriptions')
  registerPushSubscription(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(RegisterPushSubscriptionBodySchema) body: RegisterPushSubscriptionBody,
  ): Promise<RegisterPushSubscriptionResponse> {
    return this.registerPush.execute({ principal, orgId, body });
  }

  @Delete('push/subscriptions')
  @HttpCode(204)
  async unregisterPushSubscription(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UnregisterPushSubscriptionBodySchema) body: UnregisterPushSubscriptionBody,
  ): Promise<void> {
    await this.unregisterPush.execute({ principal, orgId, body });
  }

  @Post('push/test')
  @HttpCode(200)
  sendTest(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(PushTestBodySchema) body: PushTestBody,
  ): Promise<PushTestResponse> {
    return this.sendTestPush.execute({ principal, orgId, body });
  }
}
