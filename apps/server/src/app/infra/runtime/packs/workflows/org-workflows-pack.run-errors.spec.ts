import { describe, expect, test } from 'bun:test';
import { WorkflowRunValidationException } from '../../../../domain/workflow/run/workflow-run.errors.ts';
import { toWorkflowPackError } from './org-workflows-pack.errors.ts';

describe('workflow pack run error mapping', () => {
  test('preflight validation failures map to validation_error', () => {
    const error = new WorkflowRunValidationException('workflow preflight failed: missing key', {
      code: 'validation_error',
      warnings: [
        {
          code: 'vault_secret_missing',
          message: 'missing vault key',
          severity: 'error',
        },
      ],
    });
    const mapped = toWorkflowPackError(error);
    expect(mapped.code).toBe('validation_error');
  });
});
