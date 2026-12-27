import { Controller, Delete, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type { RotateNodeTokenResponse } from '@harnesys/contracts';
import { DisconnectFleetNodeUseCase } from '../../application/fleet/disconnect-fleet-node.use-case.ts';
import { ReconnectFleetNodeUseCase } from '../../application/fleet/reconnect-fleet-node.use-case.ts';
import { RemoveFleetNodeUseCase } from '../../application/fleet/remove-fleet-node.use-case.ts';
import { RotateNodeTokenUseCase } from '../../application/fleet/rotate-node-token.use-case.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { FleetManageGuard } from '../guards/org-capability.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { OrgIdHeader } from '../org-id.ts';

@UseGuards(OrgAccessGuard, FleetManageGuard)
@Controller('fleet/nodes')
export class FleetNodesController {
  constructor(
    private readonly disconnectNode: DisconnectFleetNodeUseCase,
    private readonly reconnectNode: ReconnectFleetNodeUseCase,
    private readonly removeNode: RemoveFleetNodeUseCase,
    private readonly rotateNode: RotateNodeTokenUseCase,
  ) {}

  @Post(':nodeId/disconnect')
  @HttpCode(204)
  async disconnect(@OrgIdHeader() orgId: string, @Param('nodeId') nodeId: string): Promise<void> {
    await this.disconnectNode.execute({ orgId, nodeId });
  }

  @Post(':nodeId/reconnect')
  @HttpCode(204)
  async reconnect(@OrgIdHeader() orgId: string, @Param('nodeId') nodeId: string): Promise<void> {
    await this.reconnectNode.execute({ orgId, nodeId });
  }

  @Post(':nodeId/rotate')
  async rotate(
    @OrgIdHeader() orgId: string,
    @Param('nodeId') nodeId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<RotateNodeTokenResponse> {
    return await this.rotateNode.execute({ principal, orgId, nodeId });
  }

  @Delete(':nodeId')
  @HttpCode(204)
  async remove(
    @OrgIdHeader() orgId: string,
    @Param('nodeId') nodeId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.removeNode.execute({ principal, orgId, nodeId });
  }
}
