import type { Database } from 'bun:sqlite';
import type { UserActorSeed } from '../identity-sqlite/identity-user-actor-seed.ts';

export function insertUserActorSeeds(
  sqlite: Database,
  orgId: string,
  seeds: readonly UserActorSeed[],
): number {
  if (seeds.length === 0) {
    return 0;
  }
  const now = new Date().toISOString();
  const insert = sqlite.prepare(
    `INSERT INTO actors
       (id, org_id, kind, ref_id, display_name, handle, avatar, color, status, listed,
        created_at, updated_at)
     VALUES (?, ?, 'user', ?, ?, ?, ?, ?, 'active', 1, ?, ?)
     ON CONFLICT (org_id, kind, ref_id) DO NOTHING`,
  );
  let inserted = 0;
  for (const seed of seeds) {
    inserted += insert.run(
      crypto.randomUUID(),
      orgId,
      seed.refId,
      seed.displayName,
      seed.handle,
      seed.avatar,
      seed.color,
      now,
      now,
    ).changes;
  }
  return inserted;
}
