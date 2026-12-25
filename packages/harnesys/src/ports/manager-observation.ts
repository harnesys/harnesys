import type { IssueExportQuery, IssueExportResponse } from '@harnesys/contracts';
import type { ManagerPulse, ManagerUsageReport } from '../domain/manager.ts';
import type { CapabilityScope } from '../domain/pack.ts';

export type { IssueExportQuery, IssueExportResponse } from '@harnesys/contracts';

export type ManagerUsageGroupBy = 'day' | 'agent' | 'issue' | 'run' | 'workflow';
export interface ManagerUsageQuery {
  from?: string;
  to?: string;
  groupBy?: ManagerUsageGroupBy;
}
export abstract class ManagerObservationPort {
  abstract pulse(scope: CapabilityScope): Promise<ManagerPulse>;
  abstract usage(scope: CapabilityScope, query: ManagerUsageQuery): Promise<ManagerUsageReport>;
  abstract exportIssues(
    scope: CapabilityScope,
    query: IssueExportQuery,
  ): Promise<IssueExportResponse>;
}
