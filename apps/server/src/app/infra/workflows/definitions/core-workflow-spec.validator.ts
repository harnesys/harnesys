import { Injectable } from '@harnesys/brix';
import { ValidateWorkflowResponseSchema } from '@harnesys/contracts';
import {
  compileWorkflow,
  parseWorkflowSpec,
  preflightWorkflow,
  validateWorkflowSpec as validateCoreWorkflowSpec,
  WorkflowValidationError,
} from 'harnesys';
import {
  type WorkflowSpecValidationResult,
  WorkflowSpecValidatorPort,
} from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { withWorkflowIssueActions } from '../../../domain/workflow/definition/workflow-validation.ts';

/**
 * CORE-backed validator: structural + graph/expression/reference semantics,
 * JSON Schema draft 2020-12 and normalization/compilation through `harnesys`.
 */
@Injectable()
export class CoreWorkflowSpecValidator extends WorkflowSpecValidatorPort {
  async validate(spec: unknown): Promise<WorkflowSpecValidationResult> {
    const validation = validateCoreWorkflowSpec(spec);
    const result = ValidateWorkflowResponseSchema.parse({
      valid: validation.valid,
      issues: withWorkflowIssueActions(validation.issues),
    });
    if (!result.valid) {
      return result;
    }
    try {
      const normalized = parseWorkflowSpec(spec);
      compileWorkflow(normalized, { validate: false });
      // Ensure the compiled spec can also be statically preflighted/estimated.
      preflightWorkflow(normalized);
    } catch (error) {
      if (error instanceof WorkflowValidationError) {
        return ValidateWorkflowResponseSchema.parse({
          valid: false,
          issues: withWorkflowIssueActions(error.issues),
        });
      }
      throw error;
    }
    return result;
  }
}
