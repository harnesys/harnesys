import { describe, expect, test } from 'bun:test';
import { narrowPermissions } from './prepare-org-target.workflow-policy.ts';

describe('workflow node permissions', () => {
  test('allow pre-approves ask gates but cannot override deny', () => {
    expect(
      narrowPermissions(
        { 'fs.write': 'ask', 'fs.read': 'allow', process: 'deny' },
        { 'fs.write': 'allow', process: 'allow', network: 'allow' },
      ),
    ).toEqual({
      'fs.write': 'allow',
      'fs.read': 'allow',
      process: 'deny',
      network: 'allow',
    });
  });
});
