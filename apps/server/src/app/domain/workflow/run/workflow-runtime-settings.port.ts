export interface WorkflowRuntimeSettings {
  /** Per-run and org workflow agent concurrency (1..256, default 16). */
  workflowAgentConcurrency: number;
  /** Serialized output threshold above which a result is spilled into workflow_artifacts. */
  artifactThresholdBytes: number;
  /** Default retention policy for spilled artifacts (e.g. "30d"). */
  artifactRetention: string;
}

export const DEFAULT_WORKFLOW_RUNTIME_SETTINGS: WorkflowRuntimeSettings = {
  workflowAgentConcurrency: 16,
  artifactThresholdBytes: 256 * 1024,
  artifactRetention: '30d',
};

export abstract class WorkflowRuntimeSettingsPort {
  abstract load(orgId: string): Promise<WorkflowRuntimeSettings>;
}
