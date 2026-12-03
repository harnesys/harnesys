import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { mentionSlug } from '../../domain/thread/responder-policy.ts';
import { configureSqliteReader } from '../sqlite/configure-sqlite.ts';

export interface UserActorSeed {
  refId: string;
  displayName: string;
  handle: string | null;
  avatar: string | null;
  color: string | null;
}

interface IdentityUserRow {
  user_id: string;
  login: string;
  name: string;
  avatar: string | null;
  color: string | null;
}

export interface IdentityUserSeedLayout {
  identityDbPath?: () => string;
}

export function loadUserActorSeeds(layout: IdentityUserSeedLayout, orgId: string): UserActorSeed[] {
  if (typeof layout.identityDbPath !== 'function') {
    return [];
  }
  const identityDbPath = layout.identityDbPath();
  if (!existsSync(identityDbPath)) {
    return [];
  }
  const sqlite = new Database(identityDbPath, { readwrite: true, create: false });
  try {
    sqlite.exec('PRAGMA query_only = ON;');
    configureSqliteReader(sqlite);
    const tables = new Set(
      (
        sqlite
          .query(
            `SELECT name FROM sqlite_master
             WHERE type = 'table' AND name IN ('users', 'memberships')`,
          )
          .all() as Array<{ name: string }>
      ).map((row) => row.name),
    );
    if (!tables.has('users') || !tables.has('memberships')) {
      return [];
    }
    const rows = sqlite
      .query(
        `SELECT u.id AS user_id, u.login, u.name, u.avatar, u.color
         FROM users u
         JOIN memberships m ON m.user_id = u.id
         WHERE m.org_id = ?
         ORDER BY u.id`,
      )
      .all(orgId) as IdentityUserRow[];
    return rows.map((row) => {
      const handle = mentionSlug(row.login);
      return {
        refId: row.user_id,
        displayName: row.name,
        handle: handle.length === 0 ? null : handle,
        avatar: row.avatar,
        color: row.color,
      };
    });
  } finally {
    sqlite.close();
  }
}
