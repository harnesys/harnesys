export const CREATE_ISSUES_FTS_SQL = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS issues_fts USING fts5(
    title,
    description,
    content='issues',
    content_rowid='rowid',
    tokenize='unicode61'
  )`,
  `CREATE TRIGGER IF NOT EXISTS issues_fts_ai AFTER INSERT ON issues BEGIN
    INSERT INTO issues_fts(rowid, title, description)
      VALUES (new.rowid, new.title, new.description);
  END`,
  `CREATE TRIGGER IF NOT EXISTS issues_fts_ad AFTER DELETE ON issues BEGIN
    INSERT INTO issues_fts(issues_fts, rowid, title, description)
      VALUES('delete', old.rowid, old.title, old.description);
  END`,
  `CREATE TRIGGER IF NOT EXISTS issues_fts_au AFTER UPDATE OF title, description ON issues BEGIN
    INSERT INTO issues_fts(issues_fts, rowid, title, description)
      VALUES('delete', old.rowid, old.title, old.description);
    INSERT INTO issues_fts(rowid, title, description)
      VALUES (new.rowid, new.title, new.description);
  END`,
] as const;

export function ensureIssuesFts(exec: (sql: string) => void): void {
  for (const statement of CREATE_ISSUES_FTS_SQL) {
    try {
      exec(statement);
    } catch {
      // FTS table or triggers may already exist from a partial bootstrap
    }
  }
}

export function rebuildIssuesFts(exec: (sql: string) => void): void {
  ensureIssuesFts(exec);
  exec(`INSERT INTO issues_fts(issues_fts) VALUES('rebuild')`);
}
