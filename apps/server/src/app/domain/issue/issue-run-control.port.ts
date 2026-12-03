export abstract class IssueRunControlPort {
  abstract stopActiveRun(orgId: string, issueId: string): Promise<boolean>;
}
