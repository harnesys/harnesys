import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_RUN_THREAD_LOCATORS_MIGRATION: PostgresMigration = {
  version: '0056_run_thread_locators',
  statements: [
    'ALTER TABLE runs ADD COLUMN IF NOT EXISTS start_thread_seq integer NOT NULL DEFAULT 0',
    'ALTER TABLE runs ADD COLUMN IF NOT EXISTS end_thread_seq integer',
    'ALTER TABLE runs ADD COLUMN IF NOT EXISTS root_run_id text',
    `UPDATE runs r SET start_thread_seq = COALESCE(s.min_seq, 0)
  FROM (
    SELECT org_id, run_id, MIN(thread_seq) AS min_seq
    FROM run_events
    GROUP BY org_id, run_id
  ) s
  WHERE s.org_id = r.org_id AND s.run_id = r.run_id`,
    `UPDATE runs r SET end_thread_seq = CASE
    WHEN r.status IN ('completed', 'failed', 'cancelled', 'dead_lettered') THEN s.max_seq
    ELSE NULL
  END
  FROM (
    SELECT org_id, run_id, MAX(thread_seq) AS max_seq
    FROM run_events
    GROUP BY org_id, run_id
  ) s
  WHERE s.org_id = r.org_id AND s.run_id = r.run_id`,
    `WITH RECURSIVE chain(org_id, start_run_id, run_id, parent_run_id, path, depth) AS (
    SELECT org_id, run_id, run_id, parent_run_id, ARRAY[run_id], 0
    FROM runs
    UNION ALL
    SELECT c.org_id, c.start_run_id, r.run_id, r.parent_run_id, c.path || r.run_id, c.depth + 1
    FROM chain c
    JOIN runs r ON r.org_id = c.org_id AND r.run_id = c.parent_run_id
    WHERE NOT (r.run_id = ANY(c.path))
  ),
  roots AS (
    SELECT DISTINCT ON (org_id, start_run_id)
      org_id, start_run_id, run_id AS root
    FROM chain
    ORDER BY org_id, start_run_id, depth DESC
  ),
  cyclic AS (
    SELECT DISTINCT ON (c.org_id, c.start_run_id)
      c.org_id, c.start_run_id, p.run_id AS root
    FROM chain c
    JOIN runs p ON p.org_id = c.org_id AND p.run_id = c.parent_run_id
    WHERE p.run_id = ANY(c.path)
    ORDER BY c.org_id, c.start_run_id, c.depth DESC
  )
  UPDATE runs r
  SET root_run_id = COALESCE(cyc.root, roots.root)
  FROM roots
  LEFT JOIN cyclic cyc
    ON cyc.org_id = roots.org_id AND cyc.start_run_id = roots.start_run_id
  WHERE roots.org_id = r.org_id AND roots.start_run_id = r.run_id`,
    'CREATE INDEX IF NOT EXISTS runs_thread_start_seq_idx ON runs(org_id, thread_id, start_thread_seq)',
    'CREATE INDEX IF NOT EXISTS runs_root_run_idx ON runs(org_id, root_run_id)',
  ],
};
