import { Injectable } from '@harnesys/brix';
import type { DashboardDetail } from '@harnesys/contracts';
import { DashboardNotFoundException } from '../../domain/dashboards/dashboard.error.ts';
import { DashboardStorePort } from '../../domain/dashboards/dashboard-store.port.ts';
import { DashboardsNotifierPort } from '../../domain/dashboards/dashboards-notifier.port.ts';
import { toDashboardDetail } from './dashboard.helpers.ts';

export interface SetDashboardArchiveRequest {
  orgId: string;
  dashboardId: string;
  archived: boolean;
}

@Injectable()
export class SetDashboardArchiveUseCase {
  constructor(
    private readonly store: DashboardStorePort,
    private readonly notifier: DashboardsNotifierPort,
  ) {}

  async execute(request: SetDashboardArchiveRequest): Promise<DashboardDetail> {
    const record = await this.store.setArchived(
      request.orgId,
      request.dashboardId,
      request.archived,
    );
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
