const TEXT_EXPR = "CAST(json_extract(metadata, '$.text') AS TEXT)";
const TEXT_PRESENT =
  "metadata IS NOT NULL AND json_valid(metadata) AND json_extract(metadata, '$.text') IS NOT NULL AND trim(CAST(json_extract(metadata, '$.text') AS TEXT)) <> ''";

export const CREATE_RUN_EVENTS_FTS_SQL = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS run_events_fts USING fts5(text, tokenize='unicode61')`,
  `CREATE TRIGGER IF NOT EXISTS run_events_fts_ai AFTER INSERT ON run_events
   WHEN NEW.metadata IS NOT NULL AND json_valid(NEW.metadata)
     AND json_extract(NEW.metadata, '$.text') IS NOT NULL
     AND trim(CAST(json_extract(NEW.metadata, '$.text') AS TEXT)) <> ''
   BEGIN
     INSERT INTO run_events_fts(rowid, text)
       VALUES (NEW.rowid, CAST(json_extract(NEW.metadata, '$.text') AS TEXT));
   END`,
  `CREATE TRIGGER IF NOT EXISTS run_events_fts_ad AFTER DELETE ON run_events
   BEGIN
     DELETE FROM run_events_fts WHERE rowid = OLD.rowid;
   END`,
  `CREATE TRIGGER IF NOT EXISTS run_events_fts_au AFTER UPDATE OF metadata ON run_events
   BEGIN
     DELETE FROM run_events_fts WHERE rowid = OLD.rowid;
     INSERT INTO run_events_fts(rowid, text)
       SELECT NEW.rowid, CAST(json_extract(NEW.metadata, '$.text') AS TEXT)
       WHERE NEW.metadata IS NOT NULL AND json_valid(NEW.metadata)
         AND json_extract(NEW.metadata, '$.text') IS NOT NULL
         AND trim(CAST(json_extract(NEW.metadata, '$.text') AS TEXT)) <> '';
   END`,
] as const;

export function ensureRunEventsFts(exec: (sql: string) => void): void {
  for (const statement of CREATE_RUN_EVENTS_FTS_SQL) {
    try {
      exec(statement);
    } catch {
      // FTS table or triggers may already exist from a partial bootstrap
    }
  }
}

export function rebuildRunEventsFts(exec: (sql: string) => void): void {
  ensureRunEventsFts(exec);
  exec('DELETE FROM run_events_fts');
  exec(`INSERT INTO run_events_fts(rowid, text)
    SELECT rowid, ${TEXT_EXPR} FROM run_events WHERE ${TEXT_PRESENT}`);
}
