export interface WorkflowPackErrorInit {
  code: string;
  message: string;
  action?: string;
  details?: unknown;
}

/** Typed error the server adapter can throw; the pack guard surfaces code/action to the model. */
export class WorkflowPackError extends Error {
  readonly code: string;
  readonly action?: string;
  readonly details?: unknown;

  constructor(init: WorkflowPackErrorInit) {
    super(init.message);
    this.name = 'WorkflowPackError';
    this.code = init.code;
    if (init.action !== undefined) {
      this.action = init.action;
    }
    if (init.details !== undefined) {
      this.details = init.details;
    }
  }
}

export function workflowPackError(init: WorkflowPackErrorInit): WorkflowPackError {
  return new WorkflowPackError(init);
}

export interface WorkflowToolErrorResult {
  error: string;
  code?: string;
  action?: string;
  details?: unknown;
  issues?: unknown[];
}

export async function runWorkflowGuard<T>(
  fn: () => Promise<T> | T,
): Promise<T | WorkflowToolErrorResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof WorkflowPackError) {
      return {
        error: `${err.code}: ${err.message}`,
        code: err.code,
        ...(err.action === undefined ? {} : { action: err.action }),
        ...(err.details === undefined ? {} : { details: err.details }),
      };
    }
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
