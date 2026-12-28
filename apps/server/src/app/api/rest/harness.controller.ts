// biome-ignore-all lint/style/noRestrictedImports: harness catalog controller delegates to self-contained infra/harness adapter
import { Controller, Get, Param, Query, UseGuards } from '@harnesys/brix';
import type { HarnessDriverModelsResponse, HarnessDriversResponse } from '@harnesys/contracts';
import { z } from 'zod';
import { HarnessCatalogService } from '../../infra/harness/catalog.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

const harnessModelsQuerySchema = z.object({
  refresh: z.union([z.string(), z.array(z.string())]).optional(),
});

type HarnessModelsQuery = z.infer<typeof harnessModelsQuerySchema>;

function refreshRequested(value: string | string[] | undefined): boolean {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === 'true' || raw === '1';
}

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/harness')
export class HarnessController {
  constructor(private readonly catalog: HarnessCatalogService) {}

  @Get('drivers')
  drivers(@Param('orgId') orgId: string): Promise<HarnessDriversResponse> {
    return this.catalog.listDrivers(orgId);
  }

  @Get('drivers/:driverId/models')
  models(
    @Param('orgId') orgId: string,
    @Param('driverId') driverId: string,
    @Query(harnessModelsQuerySchema) query: HarnessModelsQuery,
  ): Promise<HarnessDriverModelsResponse> {
    return this.catalog.listModels(orgId, driverId, refreshRequested(query.refresh));
  }
}
