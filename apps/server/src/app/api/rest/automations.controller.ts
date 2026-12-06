import { Controller, Get, Param, Query, UseGuards } from '@harnesys/brix';
import type { ListAutomationKindsResponse, ListAutomationsResponse } from '@harnesys/contracts';
import { z } from 'zod';
import { ListAutomationKindsUseCase } from '../../application/automations/list-automation-kinds.use-case.ts';
import { ListAutomationsUseCase } from '../../application/automations/list-automations.use-case.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

const ListAutomationsQuerySchema = z.object({
  archived: z.enum(['1', 'true']).optional(),
});

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/automations')
export class AutomationsController {
  constructor(
    private readonly listAutomations: ListAutomationsUseCase,
    private readonly listAutomationKinds: ListAutomationKindsUseCase,
  ) {}

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Query(ListAutomationsQuerySchema) query: z.infer<typeof ListAutomationsQuerySchema>,
  ): Promise<ListAutomationsResponse> {
    return await this.listAutomations.execute({
      orgId,
      ...(query.archived === undefined ? {} : { archived: true }),
    });
  }

  @Get('kinds')
  async kinds(@Param('orgId') orgId: string): Promise<ListAutomationKindsResponse> {
    return await this.listAutomationKinds.execute(orgId);
  }
}
