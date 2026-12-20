import type { WorkflowArtifactRecord } from './workflow-run.ts';

export abstract class WorkflowArtifactRepositoryPort {
  abstract insert(artifact: WorkflowArtifactRecord): Promise<WorkflowArtifactRecord>;
  abstract find(orgId: string, artifactId: string): Promise<WorkflowArtifactRecord | undefined>;
  abstract listByRun(orgId: string, runId: string): Promise<WorkflowArtifactRecord[]>;
  abstract listExpired(nowIso: string, limit?: number): Promise<WorkflowArtifactRecord[]>;
  abstract delete(orgId: string, artifactId: string): Promise<boolean>;
}
