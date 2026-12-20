import { Injectable } from '@harnesys/brix';
import {
  WORKFLOW_AGENT_CONCURRENCY_MAX,
  WORKFLOW_AGENT_CONCURRENCY_MIN,
} from '@harnesys/contracts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import {
  DEFAULT_WORKFLOW_RUNTIME_SETTINGS,
  type WorkflowRuntimeSettings,
  WorkflowRuntimeSettingsPort,
} from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';

@Injectable()
export class OrgSettingsWorkflowRuntimeSettings extends WorkflowRuntimeSettingsPort {
  constructor(private readonly settings: OrgSettingsPort) {
    super();
  }

  override async load(orgId: string): Promise<WorkflowRuntimeSettings> {
    const settings = await this.settings.load(orgId);
    const concurrency = Math.round(
      Math.min(
        WORKFLOW_AGENT_CONCURRENCY_MAX,
        Math.max(WORKFLOW_AGENT_CONCURRENCY_MIN, settings.workflowAgentConcurrency),
      ),
    );
    return {
      workflowAgentConcurrency: concurrency,
      workflowsEnabled: settings.workflowsEnabled,
      artifactThresholdBytes: DEFAULT_WORKFLOW_RUNTIME_SETTINGS.artifactThresholdBytes,
      artifactRetention: DEFAULT_WORKFLOW_RUNTIME_SETTINGS.artifactRetention,
    };
  }
}
