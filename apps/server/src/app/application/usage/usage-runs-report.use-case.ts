import { Injectable } from '@harnesys/brix';
import type { UsageRunsReport, UsageRunsReportRequest } from '../../domain/usage/usage-port.ts';
import { clampRunsLimit, clampRunsOffset, UsagePort } from '../../domain/usage/usage-port.ts';

@Injectable()
export class UsageRunsReportUseCase {
  constructor(private readonly port: UsagePort) {}

  async execute(request: UsageRunsReportRequest): Promise<UsageRunsReport> {
    return await this.port.runsReport(request.orgId, {
      orgId: request.orgId,
      ...(request.from ? { from: request.from } : {}),
      ...(request.to ? { to: request.to } : {}),
      limit: clampRunsLimit(request.limit),
      offset: clampRunsOffset(request.offset),
      ...(request.agents === undefined ? {} : { agents: request.agents }),
      ...(request.models === undefined ? {} : { models: request.models }),
      ...(request.q === undefined || request.q.trim() === '' ? {} : { q: request.q.trim() }),
    });
  }
}
