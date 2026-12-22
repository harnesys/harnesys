import { Injectable } from '@harnesys/brix';
import type { DashboardListResponse } from '@harnesys/contracts';
import { DashboardStorePort } from '../../domain/dashboards/dashboard-store.port.ts';
import { toDashboardSummary } from './dashboard.helpers.ts';

export interface ListDashboardsRequest {
  orgId: string;
  includeArchived?: boolean;
}

@Injectable()
export class ListDashboardsUseCase {
  constructor(private readonly store: DashboardStorePort) {}

  async execute(request: ListDashboardsRequest): Promise<DashboardListResponse> {
    return {
      items: (
        await this.store.list(request.orgId, {
          includeArchived: request.includeArchived === true,
        })
      )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .map((record) => toDashboardSummary(record, record.widgetCount)),
    };
  }
}
