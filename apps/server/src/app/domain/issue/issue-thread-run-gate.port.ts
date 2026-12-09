export abstract class IssueThreadRunGatePort {
  abstract canStartRun(orgId: string, threadId: string): Promise<boolean>;
}
