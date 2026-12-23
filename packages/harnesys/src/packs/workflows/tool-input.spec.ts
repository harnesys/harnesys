import { describe, expect, test } from 'bun:test';
import { validationFailedResult } from './tool-input.ts';

describe('workflow tool input errors', () => {
  test('validationFailedResult includes code and prefixed issues in details', () => {
    const result = validationFailedResult(
      'broken spec',
      [{ path: ['graph'], code: 'graph_empty', message: 'graph is empty', action: 'add a node' }],
      ['spec'],
    );
    expect(result.code).toBe('workflow_validation_failed');
    expect(result.details).toEqual({
      code: 'workflow_validation_failed',
      issues: result.issues,
    });
    expect(result.issues).toEqual([
      {
        path: ['spec', 'graph'],
        code: 'graph_empty',
        message: 'graph is empty',
        action: 'add a node',
      },
    ]);
  });
});
