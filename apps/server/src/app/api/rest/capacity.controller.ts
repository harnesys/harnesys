import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import type { CapacityMatrixResponse } from '@harnesys/contracts';
import { GetCapacityMatrixUseCase } from '../../application/capacity/get-capacity-matrix.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/capacity')
export class CapacityController {
  constructor(private readonly matrix: GetCapacityMatrixUseCase) {}

  @Get()
  get(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<CapacityMatrixResponse> {
    return this.matrix.execute({ orgId, principal });
  }
}
