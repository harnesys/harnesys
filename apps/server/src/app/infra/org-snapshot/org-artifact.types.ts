export interface OrgArtifactTableReport {
  readonly table: string;
  readonly rows: number;
}

export interface OrgArtifactExportReport {
  readonly orgId: string;
  readonly tables: readonly OrgArtifactTableReport[];
}

export interface OrgArtifactFileReport {
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly integrity: 'ok';
  readonly foreignKeys: 'ok';
  readonly schemaVersion: number | null;
}

export interface OrgArtifactImportReport {
  readonly sourceOrgId: string;
  readonly sourceOrgName: string;
  readonly orgId: string;
  readonly tables: readonly OrgArtifactTableReport[];
  readonly skippedArtifactTables: readonly string[];
  readonly artifact: OrgArtifactFileReport;
}
