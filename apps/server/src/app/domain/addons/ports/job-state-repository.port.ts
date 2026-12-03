export interface JobStateRow {
  orgId: string;
  addonId: string;
  jobId: string;
  nextRunAt: number | null;
  lastRunAt: number | null;
  lastStatus: string | null;
  enabled: boolean;
}

export abstract class JobStateRepositoryPort {
  abstract list(orgId: string, addonId?: string): Promise<JobStateRow[]>;

  abstract listAll(): Promise<JobStateRow[]>;

  abstract find(orgId: string, addonId: string, jobId: string): Promise<JobStateRow | null>;

  abstract upsert(row: JobStateRow): Promise<void>;

  abstract recordRun(
    orgId: string,
    addonId: string,
    jobId: string,
    ranAt: number,
    status: string | null,
  ): Promise<void>;

  abstract setEnabled(
    orgId: string,
    addonId: string,
    jobId: string,
    enabled: boolean,
  ): Promise<void>;

  abstract setNextRunAt(
    orgId: string,
    addonId: string,
    jobId: string,
    nextRunAt: number | null,
  ): Promise<void>;

  abstract removeAddon(orgId: string, addonId: string): Promise<void>;
}
