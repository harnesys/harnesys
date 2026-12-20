import { Injectable } from '@harnesys/brix';
import { ValidateWorkflowResponseSchema, validateWorkflowSpec } from '@harnesys/contracts';
import {
  type WorkflowSpecValidationResult,
  WorkflowSpecValidatorPort,
} from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { withWorkflowIssueActions } from '../../../domain/workflow/definition/workflow-validation.ts';

/**
 * Structural validator backed by the frozen contracts schemas.
 * Replace/bind the CORE validator on WorkflowSpecValidatorPort after G3.
 */
@Injectable()
export class StructuralWorkflowSpecValidator extends WorkflowSpecValidatorPort {
  async validate(spec: unknown): Promise<WorkflowSpecValidationResult> {
    const response = validateWorkflowSpec(spec);
    return ValidateWorkflowResponseSchema.parse({
      valid: response.valid,
      issues: withWorkflowIssueActions(response.issues),
    });
  }
}
