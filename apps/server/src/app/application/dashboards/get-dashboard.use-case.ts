import { Injectable } from '@harnesys/brix';
import type { DashboardDetail } from '@harnesys/contracts';
import { DashboardNotFoundException } from '../../domain/dashboards/dashboard.error.ts';
import { DashboardStorePort } from '../../domain/dashboards/dashboard-store.port.ts';
import { toDashboardDetail } from './dashboard.helpers.ts';

export interface GetDashboardRequest {
  orgId: string;
  dashboardId: string;
}

@Injectable()
export class GetDashboardUseCase {
  constructor(private readonly store: DashboardStorePort) {}

  async execute(request: GetDashboardRequest): Promise<DashboardDetail> {
    const record = await this.store.findDashboard(request.orgId, request.dashboardId);
    if (!record) {
      throw new DashboardNotFoundException(request.dashboardId);
    }
    return toDashboardDetail(
      record,
      await this.store.listWidgets(request.orgId, request.dashboardId),
    );
  }
}
