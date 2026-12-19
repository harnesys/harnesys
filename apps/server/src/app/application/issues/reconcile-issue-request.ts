import type { IssueDependencyRecord } from '../../domain/issue/issue.ts';

export interface ReconcileIssueRequest {
  orgId: string;
  issueId: string;
  dependencies?: IssueDependencyRecord[];
  bypassScriptGate?: boolean;
}
