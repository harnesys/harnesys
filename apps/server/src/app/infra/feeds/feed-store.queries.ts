import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export const CHUNK_SIZE = 200;
