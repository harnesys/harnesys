import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { BrowserCredentialValidationException } from '../../domain/browser/browser-credential.error.ts';
import type { BrowserCredentialUpsert } from '../../domain/browser/credential-repository.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { eachSurfaceDialect, seedOrg } from './org-surfaces.fixture.ts';

const CREDENTIAL: BrowserCredentialUpsert = {
  name: 'site',
  loginUrl: 'https://example.test/login',
  username: 'user',
  usernameSelector: '#user',
  passwordSelector: '#pass',
  submitSelector: '#submit',
  preLoginSelector: null,
  successUrlPathPrefix: '/app',
  successCookieName: null,
  successSelector: null,
  challengeCodeSelector: null,
  challengeSubmitSelector: null,
  egressHosts: ['example.test'],
};

eachSurfaceDialect((harness) => {
  describe('browser', () => {
    beforeAll(() => {
      bindOrgTransactions(harness.transactions);
    });

    afterAll(() => {
      unbindOrgTransactions();
    });

    test('credentials, lockout, and login attempt claim', async () => {
      const orgA = await seedOrg(harness, 'browser-a');
      const orgB = await seedOrg(harness, 'browser-b');
      const created = await harness.browserCredentials.put(orgA, 'cred-1', CREDENTIAL);
      expect(created.status).toBe('unverified');
      await expect(
        harness.browserCredentials.put(orgA, 'cred-2', CREDENTIAL),
      ).rejects.toBeInstanceOf(BrowserCredentialValidationException);
      expect((await harness.browserCredentials.get(orgA, 'cred-1'))?.name).toBe('site');
      await harness.browserCredentials.put(orgA, 'cred-1', { ...CREDENTIAL, name: 'site-2' });
      expect((await harness.browserCredentials.list(orgA))[0]?.name).toBe('site-2');

      const failures = await Promise.all([
        harness.browserCredentials.recordResult(orgA, 'cred-1', false),
        harness.browserCredentials.recordResult(orgA, 'cred-1', false),
      ]);
      expect(failures.map((row) => row.failureCount).sort()).toEqual([1, 2]);
      await harness.browserCredentials.recordResult(orgA, 'cred-1', false);
      expect((await harness.browserCredentials.get(orgA, 'cred-1'))?.status).toBe('locked');
      expect((await harness.browserCredentials.resetStatus(orgA, 'cred-1')).status).toBe(
        'unverified',
      );

      const attempt = await harness.browserAttempts.start({
        orgId: orgA,
        credentialId: 'cred-1',
        kind: 'manual',
        runId: null,
        threadId: null,
      });
      expect((await harness.browserAttempts.active(orgA, 'cred-1'))?.attemptId).toBe(
        attempt.attemptId,
      );
      expect(await harness.browserAttempts.active(orgB, 'cred-1')).toBeNull();

      const submitted = await Promise.allSettled([
        harness.browserAttempts.submit({
          orgId: orgA,
          attemptId: attempt.attemptId,
          credentialId: 'cred-1',
          input: { code: '111111' },
        }),
        harness.browserAttempts.submit({
          orgId: orgA,
          attemptId: attempt.attemptId,
          credentialId: 'cred-1',
          input: { code: '222222' },
        }),
      ]);
      expect(submitted.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
      expect(submitted.filter((row) => row.status === 'rejected')).toHaveLength(1);
      expect(await harness.browserAttempts.active(orgA, 'cred-1')).toBeNull();
      expect(await harness.browserAttempts.takeInput(orgA, attempt.attemptId)).toBeDefined();
      await harness.browserAttempts.complete(orgA, attempt.attemptId);
      await harness.browserCredentials.delete(orgA, 'cred-1');
      expect(await harness.browserCredentials.get(orgA, 'cred-1')).toBeNull();
    });
  });
});
