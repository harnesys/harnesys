import { Injectable } from '@harnesys/brix';
import type { DashboardDetail, UpdateDashboardBody } from '@harnesys/contracts';
import { DashboardNotFoundException } from '../../domain/dashboards/dashboard.error.ts';
import { DashboardStorePort } from '../../domain/dashboards/dashboard-store.port.ts';
import { DashboardsNotifierPort } from '../../domain/dashboards/dashboards-notifier.port.ts';
import { toDashboardDetail } from './dashboard.helpers.ts';

export interface UpdateDashboardRequest {
  orgId: string;
  dashboardId: string;
  body: UpdateDashboardBody;
}

@Injectable()
export class UpdateDashboardUseCase {
  constructor(
    private readonly store: DashboardStorePort,
    private readonly notifier: DashboardsNotifierPort,
  ) {}

  async execute(request: UpdateDashboardRequest): Promise<DashboardDetail> {
    const record = await this.store.updateDashboard(request.orgId, request.dashboardId, {
      ...(request.body.name !== undefined ? { name: request.body.name } : {}),
      ...(request.body.color !== undefined ? { color: request.body.color } : {}),
      ...(request.body.icon !== undefined ? { icon: request.body.icon } : {}),
      updatedAt: new Date().toISOString(),
    });
    if (!record) {
      throw new DashboardNotFoundException(request.dashboardId);
    }
    const detail = toDashboardDetail(
      record,
      await this.store.listWidgets(request.orgId, request.dashboardId),
    );
    this.notifier.changed(request.orgId, request.dashboardId, 'dashboard.updated', {
      dashboard: detail,
    });
    return detail;
  }
}
