import type { WorkflowValidationIssue } from '@harnesys/contracts';

export interface WorkflowSpecValidationResult {
  valid: boolean;
  issues: WorkflowValidationIssue[];
}

/**
 * Port for workflow spec validation.
 *
 * SR-DEF binds the structural (contracts) validator now; after G3 the CORE
 * graph/expression validator adapter should be bound to the same port so
 * validation, create/update and publish share a single implementation.
 */
export abstract class WorkflowSpecValidatorPort {
  abstract validate(spec: unknown): Promise<WorkflowSpecValidationResult>;
}
