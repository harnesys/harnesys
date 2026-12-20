import { describe, expect, test } from 'bun:test';
import { workflowArtifactContentPath } from '@harnesys/contracts';
import { workflowArtifactContentUrl } from './workflows';

describe('workflow artifact content URL helpers', () => {
  test('builds the org-scoped content path and encodes path segments', () => {
    expect(workflowArtifactContentPath('org/1', 'artifact?x=1')).toBe(
      '/api/orgs/org%2F1/workflow-artifacts/artifact%3Fx%3D1/content',
    );
  });

  test('resolves the URL through apiUrl without embedding credentials', () => {
    const url = workflowArtifactContentUrl('org-1', 'artifact-1');
    expect(url.endsWith('/api/orgs/org-1/workflow-artifacts/artifact-1/content')).toBe(true);
    expect(url.includes('token=')).toBe(false);
  });
});
