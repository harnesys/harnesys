import { lockRow } from './org-sql.ts';
import type { OrgSession } from './persistence-provider.ts';

interface RowLockable<Q> {
  forUpdate(): Q;
}

export function rowLocked<Q extends RowLockable<Q>>(query: Q, session: OrgSession): Q {
  return lockRow(query, session);
}
