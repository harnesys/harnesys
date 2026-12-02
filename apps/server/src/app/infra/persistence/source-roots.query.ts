import type { Kysely, Transaction } from 'kysely';
import type { SourceRoot } from '../thread/legacy-workspace-ref.ts';
import type { OrgDB } from './schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface SourceRootColumn {
  sourceId: string;
  root: string | null;
}

export function toSourceRoots(rows: ReadonlyArray<SourceRootColumn>): SourceRoot[] {
  const roots: SourceRoot[] = [];
  for (const row of rows) {
    if (typeof row.root === 'string' && row.root.length > 0) {
      roots.push({ sourceId: row.sourceId, root: row.root });
    }
  }
  return roots;
}

export async function sourceRootsOf(executor: OrgExecutor, orgId: string): Promise<SourceRoot[]> {
  const rows = await executor
    .selectFrom('source_materializations')
    .select(['source_id', 'local_path'])
    .where('org_id', '=', orgId)
    .execute();
  return toSourceRoots(rows.map((row) => ({ sourceId: row.source_id, root: row.local_path })));
}
