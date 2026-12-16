import { Body, Controller, HttpCode, Param, Post, Public } from '@harnesys/brix';
import type {
  RotatePushSubscriptionBody,
  RotatePushSubscriptionResponse,
} from '@harnesys/contracts';
import { RotatePushSubscriptionBodySchema } from '@harnesys/contracts';
import { RotatePushSubscriptionUseCase } from '../../application/notifications/rotate-push-subscription.use-case.ts';

@Controller('orgs/:orgId/notifications/push')
export class PushRotationController {
  constructor(private readonly rotatePush: RotatePushSubscriptionUseCase) {}

  @Public()
  @Post('rotate')
  @HttpCode(200)
  rotate(
    @Param('orgId') orgId: string,
    @Body(RotatePushSubscriptionBodySchema) body: RotatePushSubscriptionBody,
  ): Promise<RotatePushSubscriptionResponse> {
    return this.rotatePush.execute({
      orgId,
      token: body.token,
      subscription: body.subscription,
    });
  }
}
