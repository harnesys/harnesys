import { Injectable } from '@harnesys/brix';
import type { DashboardCatalogEntryDto, DashboardsCatalogResponse } from '@harnesys/contracts';
import { dashboardCatalogResponse } from '@harnesys/contracts';
import { AddonDashboardCatalogPort } from '../../domain/addons/ports/dashboard-catalog.port.ts';

@Injectable()
export class GetDashboardsCatalogUseCase {
  constructor(private readonly addons: AddonDashboardCatalogPort) {}

  execute(orgId: string): DashboardsCatalogResponse {
    const core = dashboardCatalogResponse().items;
    const contributed: DashboardCatalogEntryDto[] = this.addons.list(orgId).map((entry) => ({
      id: `${entry.addonId}:${entry.entryId}`,
      label: entry.label,
      description: entry.description,
      method: entry.method,
      path: `/orgs/:orgId/addons/${entry.addonId}/r${entry.path}`,
      querySchema: entry.querySchema ?? null,
      responseSchema: entry.responseSchema,
      invalidatedBy: [...entry.refreshTopics],
    }));
    return { items: [...core, ...contributed] };
  }
}
