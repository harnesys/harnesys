export abstract class IssueReconcilerPort {
  abstract reconcileIssue(orgId: string, issueId: string): Promise<void>;
  abstract reconcileOrg(orgId: string): Promise<void>;
}
