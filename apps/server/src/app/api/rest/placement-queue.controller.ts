import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import type { PlacementQueueResponse } from '@harnesys/contracts';
import { ListPlacementQueueUseCase } from '../../application/fleet/list-placement-queue.use-case.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { FleetReadGuard } from '../guards/org-capability.guard.ts';
import { OrgIdHeader } from '../org-id.ts';

@UseGuards(OrgAccessGuard, FleetReadGuard)
@Controller('fleet')
export class PlacementQueueController {
  constructor(private readonly listPlacementQueue: ListPlacementQueueUseCase) {}

  @Get('profiles/:profileId/queue')
  async profileQueue(
    @OrgIdHeader() orgId: string,
    @Param('profileId') profileId: string,
  ): Promise<PlacementQueueResponse> {
    return await this.listPlacementQueue.execute({ orgId, profileId });
  }
}
