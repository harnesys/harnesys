import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Kysely } from 'kysely';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ArchiveRetentionAdapter } from './archive-retention.adapter.ts';

export const ORG = 'org-archive-retention';
export const OLD = '2025-12-01T00:00:00.000Z';
export const RECENT = '2026-02-01T00:00:00.000Z';
export const CUTOFF = '2026-01-01T00:00:00.000Z';
export const NOW = '2026-03-01T00:00:00.000Z';

export interface ArchiveHarness {
  adapter: ArchiveRetentionAdapter;
  db: Kysely<OrgDB>;
  deletedArtifactRefs: string[];
  dispose(): void;
}

export async function createArchiveRetentionHarness(): Promise<ArchiveHarness> {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-archive-retention-'));
  const layout = createTestLayout(home);
  layout.ensureOrgDir(ORG);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  const deletedArtifactRefs: string[] = [];
  const adapter = new ArchiveRetentionAdapter(provider, transactions, {
    delete: async (_orgId: string, storageRef: string) => {
      deletedArtifactRefs.push(storageRef);
    },
  } as never);
  const session = await provider.openOrg(ORG);
  return {
    adapter,
    db: session.kysely,
    deletedArtifactRefs,
    dispose: () => {
      unbindOrgTransactions();
      rmSync(home, { recursive: true, force: true });
    },
  };
}

export async function seedWorkflow(
  db: Kysely<OrgDB>,
  orgId: string,
  definitionId: string,
  versionId = 'version-1',
): Promise<void> {
  await db
    .insertInto('workflow_definitions')
    .values({
      id: definitionId,
      org_id: orgId,
      slug: definitionId,
      name: definitionId,
      status: 'active',
      active_version_id: versionId,
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
  await db
    .insertInto('workflow_versions')
    .values({
      id: versionId,
      org_id: orgId,
      definition_id: definitionId,
      version_number: 1,
      status: 'published',
      spec_json: '{}',
      content_hash: 'hash',
      created_at: NOW,
    })
    .execute();
}
