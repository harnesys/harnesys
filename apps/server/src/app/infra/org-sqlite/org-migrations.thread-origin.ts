import type { Database } from 'bun:sqlite';

export const THREAD_ORIGIN_MIGRATION_VERSION = '0055_thread_origin';

interface TriggerTargetRow {
  target_json: string;
}

interface ThreadRow {
  id: string;
  policy: string;
  metadata: string;
}

export function applyThreadOriginMigration(sqlite: Database): void {
  if (
    !hasTable(sqlite, 'threads') ||
    !hasTable(sqlite, 'addon_trigger_instances') ||
    !hasColumn(sqlite, 'threads', 'policy') ||
    !hasColumn(sqlite, 'threads', 'metadata') ||
    !hasColumn(sqlite, 'addon_trigger_instances', 'target_json')
  ) {
    return;
  }
  const targetIds = new Set<string>();
  const targets = sqlite
    .query('SELECT target_json FROM addon_trigger_instances')
    .all() as TriggerTargetRow[];
  for (const target of targets) {
    const threadId = parseObject(target.target_json)?.threadId;
    if (typeof threadId === 'string' && threadId.length > 0) {
      targetIds.add(threadId);
    }
  }
  const select = sqlite.query('SELECT id, policy, metadata FROM threads WHERE id = ?');
  const update = sqlite.query('UPDATE threads SET metadata = ? WHERE id = ?');
  for (const threadId of targetIds) {
    const thread = select.get(threadId) as ThreadRow | null;
    if (thread === null || parseObject(thread.policy)?.historyMode !== 'none') {
      continue;
    }
    const metadata = parseObject(thread.metadata) ?? {};
    if (metadata.origin !== undefined) {
      continue;
    }
    update.run(JSON.stringify({ ...metadata, origin: 'automation' }), threadId);
  }
}

function hasTable(sqlite: Database, name: string): boolean {
  const row = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | null;
  return row !== null;
}

function hasColumn(sqlite: Database, table: string, column: string): boolean {
  const columns = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((entry) => entry.name === column);
}

function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
