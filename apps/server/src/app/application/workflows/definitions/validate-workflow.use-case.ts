import { Injectable } from '@harnesys/brix';
import { type ValidateWorkflowResponse, ValidateWorkflowResponseSchema } from '@harnesys/contracts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { withWorkflowIssueActions } from '../../../domain/workflow/definition/workflow-validation.ts';

export interface ValidateWorkflowRequest {
  orgId: string;
  spec: unknown;
}

@Injectable()
export class ValidateWorkflowUseCase {
  constructor(private readonly validator: WorkflowSpecValidatorPort) {}

  async execute(request: ValidateWorkflowRequest): Promise<ValidateWorkflowResponse> {
    const result = await this.validator.validate(request.spec);
    return ValidateWorkflowResponseSchema.parse({
      valid: result.valid,
      issues: withWorkflowIssueActions(result.issues),
    });
  }
}
