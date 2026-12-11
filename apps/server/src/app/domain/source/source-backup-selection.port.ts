export interface SourceBackupSelectionRecord {
  orgId: string;
  sourceId: string;
  include: boolean;
  updatedAt: string;
}

export abstract class SourceBackupSelectionPort {
  abstract listForOrg(orgId: string): Promise<SourceBackupSelectionRecord[]>;
  abstract setInclude(
    orgId: string,
    sourceId: string,
    include: boolean,
    updatedAt: string,
  ): Promise<void>;
  abstract ensureWorkspaceRow(orgId: string, sourceId: string, updatedAt: string): Promise<void>;
  abstract removeForSource(orgId: string, sourceId: string): Promise<void>;
}
