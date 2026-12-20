import { describe, expect, test } from 'bun:test';
import { orgTransactions } from '../../src/app/domain/persistence/transaction-context.ts';
import { MissingTransactionPortException } from '../../src/app/domain/persistence/transaction.error.ts';
import { orgHeaders, startTestServer } from './index.ts';

describe('server test harness lifecycle', () => {
  test('releases the process-wide transaction port on close so another server can start', async () => {
    const first = await startTestServer();
    try {
      const health = await first.request('/api/health');
      expect(health.status).toBe(200);
      const auth = await first.login();
      const org = await first.createOrg(auth, 'First Org');
      expect(org.orgId.length).toBeGreaterThan(0);
      expect(() => orgTransactions()).not.toThrow();
    } finally {
      await first.close();
    }
    // close is idempotent
    await first.close();
    expect(() => orgTransactions()).toThrow(MissingTransactionPortException);

    const second = await startTestServer();
    try {
      const health = await second.request('/api/health');
      expect(health.status).toBe(200);
      const auth = await second.login();
      const org = await second.createOrg(auth, 'Second Org');
      expect(org.orgId.length).toBeGreaterThan(0);

      const me = await second.api<{ capabilities: string[] }>('/session/me', {
        headers: orgHeaders(auth, org.orgId),
      });
      expect(me.capabilities.length).toBeGreaterThan(0);
    } finally {
      await second.close();
    }
    expect(() => orgTransactions()).toThrow(MissingTransactionPortException);
  }, 60_000);

  test('can disable bundled system skill seeding explicitly', async () => {
    const server = await startTestServer({ seedSystemSkills: false });
    try {
      const auth = await server.login();
      const org = await server.createOrg(auth, 'Unseeded Skills Org');
      const listed = await server.api<{
        skills: Array<{ name: string; origin: { kind: string } }>;
      }>(`/orgs/${org.orgId}/skills`, {
        headers: orgHeaders(auth, org.orgId),
      });
      expect(listed.skills.filter((skill) => skill.origin.kind === 'system')).toHaveLength(0);
    } finally {
      await server.close();
    }
  }, 60_000);
});
