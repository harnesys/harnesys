import { describe, expect, test } from 'bun:test';
import { narrowPermissions } from './prepare-org-target.workflow-policy.ts';

describe('workflow node permissions', () => {
  test('allow pre-approves ask gates but cannot override deny', () => {
    expect(
      narrowPermissions(
        { 'tool:write_file': 'ask', 'tool:read_file': 'allow', 'tool:shell': 'deny' },
        { 'tool:write_file': 'allow', 'tool:shell': 'allow', 'tool:fetch': 'allow' },
      ),
    ).toEqual({
      'tool:write_file': 'allow',
      'tool:read_file': 'allow',
      'tool:shell': 'deny',
      'tool:fetch': 'allow',
    });
  });
});
