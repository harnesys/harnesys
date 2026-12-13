import type { RunCapacityDecision, RunCapacityScope } from './run-capacity.ts';

export interface RunAdmissionRequest {
  orgId: string;
  runId: string;
  agentId: string;
  boardId: string | null;
  statusKey: string | null;
  scopes: readonly RunCapacityScope[];
}

export interface RunAdmissionUsage {
  organization: number;
  boards: ReadonlyMap<string, number>;
  columns: ReadonlyMap<string, number>;
  agents: ReadonlyMap<string, number>;
  queued: number;
}

export abstract class RunAdmissionPort {
  abstract admit(input: RunAdmissionRequest): Promise<RunCapacityDecision>;
  abstract release(orgId: string, runId: string): Promise<void>;
  abstract usage(orgId: string): Promise<RunAdmissionUsage>;
  abstract reconcile(orgId: string): Promise<void>;
}
