import { describe, expect, test } from 'bun:test';
import { sweepEscalationOrgs } from './escalation-worker.adapter.ts';

describe('escalation fan-out sweep', () => {
  test('one org failing does not stop the remaining orgs', async () => {
    const swept: string[] = [];
    const failed: string[] = [];
    await sweepEscalationOrgs({
      orgIds: ['org-a', 'org-b', 'org-c'],
      sweep: async (orgId) => {
        if (orgId === 'org-b') {
          throw new Error('database is locked');
        }
        swept.push(orgId);
      },
      onError: (orgId, _error, durationMs) => {
        expect(durationMs).toBeGreaterThanOrEqual(0);
        failed.push(orgId);
      },
    });
    expect(swept).toEqual(['org-a', 'org-c']);
    expect(failed).toEqual(['org-b']);
  });
});
