export interface OrgArtifactTableReport {
  readonly table: string;
  readonly rows: number;
}

export interface OrgArtifactExportReport {
  readonly orgId: string;
  readonly tables: readonly OrgArtifactTableReport[];
}

export interface OrgArtifactImportReport {
  readonly sourceOrgId: string;
  readonly orgId: string;
  readonly tables: readonly OrgArtifactTableReport[];
  readonly skippedArtifactTables: readonly string[];
}
