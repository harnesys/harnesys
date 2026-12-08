import { Injectable } from '@harnesys/brix';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import type { UsageReport, UsageReportRequest } from '../../domain/usage/usage-port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';

@Injectable()
export class UsageReportUseCase {
  constructor(
    private readonly port: UsagePort,
    private readonly orgSettings: OrgSettingsPort,
  ) {}

  async execute(request: UsageReportRequest): Promise<UsageReport> {
    const settings = await this.orgSettings.load(request.orgId);
    return await this.port.report(request.orgId, {
      ...request,
      timezone: request.timezone ?? settings.timezone,
    });
  }
}
