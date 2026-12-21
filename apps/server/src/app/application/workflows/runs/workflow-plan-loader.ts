import { Injectable } from '@harnesys/brix';
import type { WorkflowSpec } from '@harnesys/contracts';
import { type CompiledWorkflowPlan, compileWorkflow } from 'harnesys';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowRunValidationException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';

export interface LoadedWorkflowSpec {
  spec: WorkflowSpec;
  plan: CompiledWorkflowPlan;
  source: 'version' | 'amendment';
  amendmentId?: string;
}

@Injectable()
export class WorkflowPlanLoader {
  constructor(
    private readonly definitions: WorkflowDefinitionReaderPort,
    private readonly amendments: WorkflowAmendmentRepositoryPort,
  ) {}

  async loadSpec(run: WorkflowRunRecord): Promise<LoadedWorkflowSpec> {
    if (run.currentAmendmentId !== null) {
      const amendment = await this.amendments.find(run.orgId, run.currentAmendmentId);
      if (amendment === undefined) {
        throw new WorkflowRunValidationException(
          `workflow run references missing amendment ${run.currentAmendmentId}`,
          { runId: run.id, amendmentId: run.currentAmendmentId },
        );
      }
      const plan = compileWorkflow(amendment.derivedSpec, { validate: true });
      return {
        spec: plan.spec,
        plan,
        source: 'amendment',
        amendmentId: amendment.id,
      };
    }
    const version = await this.definitions.resolveVersion(
      run.orgId,
      run.definitionId,
      run.versionId,
    );
    if (version === undefined) {
      throw new WorkflowRunValidationException(
        `workflow version ${run.versionId} for run ${run.id} was not found`,
        { runId: run.id, workflowId: run.definitionId, versionId: run.versionId },
      );
    }
    const plan = compileWorkflow(version.spec, { validate: true });
    return { spec: plan.spec, plan, source: 'version' };
  }
}
