import type { Database } from 'bun:sqlite';

export const RULE_TARGETS_MIGRATION_VERSION = '0047_rule_targets';

export interface RuleTargetsMigrationCounts {
  rules: number;
  assignMigrated: number;
  assignDropped: number;
  notifyMigrated: number;
  rulesDisabled: number;
  malformed: number;
  ruleAuthors: number;
}

const EMPTY_COUNTS: RuleTargetsMigrationCounts = {
  rules: 0,
  assignMigrated: 0,
  assignDropped: 0,
  notifyMigrated: 0,
  rulesDisabled: 0,
  malformed: 0,
  ruleAuthors: 0,
};

interface RuleRow {
  id: string;
  org_id: string;
  actions: string;
  enabled: number;
}

interface LegacyAction {
  type?: unknown;
  agentId?: unknown;
  executionProfileId?: unknown;
  roleKey?: unknown;
  text?: unknown;
}

export function applyRuleTargetsMigration(sqlite: Database): RuleTargetsMigrationCounts {
  const counts = { ...EMPTY_COUNTS };
  if (!tableExists(sqlite, 'board_rules')) {
    return counts;
  }
  counts.ruleAuthors = backfillRuleAuthors(sqlite);
  const rows = sqlite
    .query('SELECT id, org_id, actions, enabled FROM board_rules')
    .all() as RuleRow[];
  counts.rules = rows.length;
  const findActor = sqlite.prepare(
    `SELECT id FROM actors WHERE org_id = ? AND kind = 'agent' AND ref_id = ? LIMIT 1`,
  );
  const updateRule = sqlite.prepare(
    'UPDATE board_rules SET actions = ?, enabled = ? WHERE org_id = ? AND id = ?',
  );
  sqlite.transaction(() => {
    for (const row of rows) {
      const result = rewriteActions(row, findActor);
      if (result.malformed) {
        counts.malformed += 1;
        continue;
      }
      counts.assignMigrated += result.assignMigrated;
      counts.assignDropped += result.assignDropped;
      counts.notifyMigrated += result.notifyMigrated;
      const emptied = result.actions.length === 0 && row.enabled === 1;
      if (emptied) {
        counts.rulesDisabled += 1;
      }
      if (!result.changed) {
        continue;
      }
      updateRule.run(JSON.stringify(result.actions), emptied ? 0 : row.enabled, row.org_id, row.id);
    }
  })();
  return counts;
}

function rewriteActions(
  row: RuleRow,
  findActor: { get: (...params: string[]) => unknown },
): {
  actions: unknown[];
  changed: boolean;
  malformed: boolean;
  assignMigrated: number;
  assignDropped: number;
  notifyMigrated: number;
} {
  const parsed = parseActions(row.actions);
  if (parsed === null) {
    return {
      actions: [],
      changed: false,
      malformed: true,
      assignMigrated: 0,
      assignDropped: 0,
      notifyMigrated: 0,
    };
  }
  const actions: unknown[] = [];
  let assignMigrated = 0;
  let assignDropped = 0;
  let notifyMigrated = 0;
  for (const raw of parsed) {
    const rewritten = rewriteAction(raw, row, findActor);
    if (rewritten.kind === 'assign') {
      assignMigrated += 1;
      actions.push(rewritten.action);
      continue;
    }
    if (rewritten.kind === 'drop') {
      assignDropped += 1;
      continue;
    }
    if (rewritten.kind === 'notify') {
      notifyMigrated += 1;
    }
    actions.push(rewritten.action);
  }
  return {
    actions,
    changed: assignMigrated + assignDropped + notifyMigrated > 0,
    malformed: false,
    assignMigrated,
    assignDropped,
    notifyMigrated,
  };
}

type RewrittenAction =
  | { kind: 'assign' | 'notify' | 'keep'; action: unknown }
  | { kind: 'drop'; action: null };

function rewriteAction(
  raw: unknown,
  row: RuleRow,
  findActor: { get: (...params: string[]) => unknown },
): RewrittenAction {
  const action = raw as LegacyAction;
  if (action.type === 'assign_agent') {
    const actor =
      typeof action.agentId === 'string'
        ? (findActor.get(row.org_id, action.agentId) as { id: string } | null)
        : null;
    if (actor === null) {
      return { kind: 'drop', action: null };
    }
    return {
      kind: 'assign',
      action: {
        type: 'assign',
        target: { kind: 'actor', actorId: actor.id },
        ...(typeof action.executionProfileId === 'string'
          ? { executionProfileId: action.executionProfileId }
          : {}),
      },
    };
  }
  if (action.type === 'notify_owner') {
    return {
      kind: 'notify',
      action: {
        type: 'notify',
        targets: [{ targetKind: 'org-role', role: 'owner' }],
        text:
          typeof action.text === 'string' && action.text.length > 0
            ? action.text
            : 'Rule notification',
      },
    };
  }
  return { kind: 'keep', action: raw };
}

function parseActions(raw: string): unknown[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function backfillRuleAuthors(sqlite: Database): number {
  if (!hasColumn(sqlite, 'board_rules', 'created_by_actor_id')) {
    sqlite.exec(
      'ALTER TABLE board_rules ADD COLUMN created_by_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL',
    );
  }
  return sqlite.run(
    `UPDATE board_rules
     SET created_by_actor_id = (
       SELECT actors.id FROM actors
       WHERE actors.org_id = board_rules.org_id
         AND actors.kind = 'user'
         AND actors.ref_id = board_rules.created_by_user_id
       LIMIT 1
     )
     WHERE created_by_user_id IS NOT NULL
       AND created_by_actor_id IS NULL`,
  ).changes;
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}

function hasColumn(sqlite: Database, table: string, column: string): boolean {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}
