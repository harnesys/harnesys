import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { accountRecord, appRecord, eachSurfaceDialect, seedOrg } from './org-surfaces.fixture.ts';

eachSurfaceDialect((harness) => {
  describe('apps and accounts', () => {
    beforeAll(() => {
      bindOrgTransactions(harness.transactions);
    });

    afterAll(() => {
      unbindOrgTransactions();
    });

    test('CRUD, isolation, and referential cleanup', async () => {
      const orgA = await seedOrg(harness, 'apps-a');
      const orgB = await seedOrg(harness, 'apps-b');
      await harness.apps.insert(appRecord('app-1', orgA));
      await harness.apps.insert(appRecord('app-1', orgB));
      expect((await harness.apps.findById(orgA, 'app-1'))?.orgId).toBe(orgA);
      expect(await harness.apps.list(orgA)).toHaveLength(1);

      await harness.accounts.insert(accountRecord('acc-1', orgA, 'app-1'));
      await harness.accounts.insert(accountRecord('acc-1', orgB, 'app-1'));
      expect((await harness.accounts.findById(orgA, 'acc-1'))?.orgId).toBe(orgA);
      expect(await harness.accounts.listByApp(orgA, 'app-1')).toHaveLength(1);
      expect(
        (
          await harness.accounts.findByIdentity(orgA, {
            kind: 'github-installation',
            externalAccountId: 'ext-1',
            partition: '',
          })
        )?.id,
      ).toBe('acc-1');

      await expect(harness.apps.remove(orgA, 'app-1')).rejects.toBeTruthy();
      await harness.accounts.remove(orgA, 'acc-1');
      await harness.apps.remove(orgA, 'app-1');
      expect(await harness.apps.findById(orgA, 'app-1')).toBeNull();
      expect(await harness.accounts.findById(orgA, 'acc-1')).toBeNull();
      expect(await harness.apps.list(orgB)).toHaveLength(1);
      expect(await harness.accounts.listByKind(orgB, 'github-installation')).toHaveLength(1);
    });
  });
});
