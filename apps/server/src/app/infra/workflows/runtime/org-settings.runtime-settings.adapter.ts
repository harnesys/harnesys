import { Injectable } from '@harnesys/brix';
import {
  WORKFLOW_AGENT_CONCURRENCY_DEFAULT,
  WORKFLOW_AGENT_CONCURRENCY_MAX,
  WORKFLOW_AGENT_CONCURRENCY_MIN,
} from '@harnesys/contracts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import {
  DEFAULT_WORKFLOW_RUNTIME_SETTINGS,
  type WorkflowRuntimeSettings,
  WorkflowRuntimeSettingsPort,
} from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

@Injectable()
export class OrgSettingsWorkflowRuntimeSettings extends WorkflowRuntimeSettingsPort {
  constructor(private readonly settings: OrgSettingsPort) {
    super();
  }

  override async load(orgId: string): Promise<WorkflowRuntimeSettings> {
    const raw = (await this.settings.load(orgId)) as unknown as Record<string, unknown>;
    const workflow =
      raw.workflow !== null && typeof raw.workflow === 'object'
        ? (raw.workflow as Record<string, unknown>)
        : {};
    const requestedConcurrency = numberOr(
      workflow.workflowAgentConcurrency ?? raw.workflowAgentConcurrency,
      WORKFLOW_AGENT_CONCURRENCY_DEFAULT,
    );
    const concurrency = Math.round(
      Math.min(WORKFLOW_AGENT_CONCURRENCY_MAX, Math.max(WORKFLOW_AGENT_CONCURRENCY_MIN, requestedConcurrency)),
    );
    const threshold = numberOr(
      workflow.artifactThresholdBytes ?? raw.artifactThresholdBytes,
      DEFAULT_WORKFLOW_RUNTIME_SETTINGS.artifactThresholdBytes,
    );
    const retentionValue = workflow.artifactRetention ?? raw.artifactRetention;
    const retention =
      typeof retentionValue === 'string' && retentionValue.length > 0
        ? retentionValue
        : DEFAULT_WORKFLOW_RUNTIME_SETTINGS.artifactRetention;
    return {
      workflowAgentConcurrency: concurrency,
      artifactThresholdBytes:
        threshold > 0 ? Math.floor(threshold) : DEFAULT_WORKFLOW_RUNTIME_SETTINGS.artifactThresholdBytes,
      artifactRetention: retention,
    };
  }
}
