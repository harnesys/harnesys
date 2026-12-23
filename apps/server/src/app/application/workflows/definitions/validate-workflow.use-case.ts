import { Injectable } from '@harnesys/brix';
import { type ValidateWorkflowResponse, ValidateWorkflowResponseSchema } from '@harnesys/contracts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { validateWorkflowSpecInOrg } from './workflow.helpers.ts';

export interface ValidateWorkflowRequest {
  orgId: string;
  spec: unknown;
  workflowId?: string;
}

@Injectable()
export class ValidateWorkflowUseCase {
  constructor(
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly repository: WorkflowDefinitionRepositoryPort,
  ) {}

  async execute(request: ValidateWorkflowRequest): Promise<ValidateWorkflowResponse> {
    const result = await validateWorkflowSpecInOrg(this.validator, request.spec, {
      orgId: request.orgId,
      repository: this.repository,
      ...(request.workflowId === undefined ? {} : { currentWorkflowId: request.workflowId }),
    });
    return ValidateWorkflowResponseSchema.parse({
      valid: result.valid,
      issues: result.issues,
    });
  }
}
