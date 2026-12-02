import { eq } from 'drizzle-orm';
import { toSourceRoots } from '../persistence/source-roots.query.ts';
import type { SourceRoot } from '../thread/legacy-workspace-ref.ts';
import { sourceMaterializations } from './org.schema.ts';
import type { OrgSqliteDb } from './org-sqlite-session.ts';

export function sourceRootsOf(db: OrgSqliteDb, orgId: string): SourceRoot[] {
  return toSourceRoots(
    db
      .select({
        sourceId: sourceMaterializations.sourceId,
        root: sourceMaterializations.localPath,
      })
      .from(sourceMaterializations)
      .where(eq(sourceMaterializations.orgId, orgId))
      .all(),
  );
}
