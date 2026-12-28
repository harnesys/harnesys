import { describe, expect, test } from 'bun:test';
import { AddonException } from '../../../domain/addons/errors.ts';
import { assertAddonSqlAllowed, isAddonSqlAllowed } from './sql-guard.ts';

describe('addon SQL guard — lexer and allowlist', () => {
  describe('allows legitimate DDL, DML, transactions, bare VACUUM, and whitelisted PRAGMA reads', () => {
    const allowed: readonly [string, string][] = [
      ['SELECT', 'SELECT id, text FROM notes WHERE id = ? ORDER BY id LIMIT 10'],
      ['VALUES', "VALUES (1, 'a'), (2, 'b')"],
      ['WITH + SELECT', 'WITH recent AS (SELECT id FROM notes LIMIT 5) SELECT * FROM recent'],
      [
        'WITH RECURSIVE + DELETE',
        'WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM ids WHERE n < 3) DELETE FROM notes WHERE id IN (SELECT n FROM ids)',
      ],
      ['INSERT', 'INSERT OR IGNORE INTO notes (id, body) VALUES (?, ?)'],
      ['REPLACE', 'REPLACE INTO kv (k, v) VALUES (?, ?)'],
      ['UPDATE', 'UPDATE notes SET body = ? WHERE id = ?'],
      ['DELETE', 'DELETE FROM notes WHERE id = ?'],
      [
        'CREATE TABLE',
        'CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, body TEXT NOT NULL)',
      ],
      ['CREATE INDEX', 'CREATE UNIQUE INDEX IF NOT EXISTS idx_notes_body ON notes (body)'],
      ['ALTER TABLE', "ALTER TABLE notes ADD COLUMN label TEXT NOT NULL DEFAULT ''"],
      ['DROP TABLE', 'DROP TABLE IF EXISTS old_notes'],
      ['BEGIN / COMMIT', 'BEGIN IMMEDIATE; INSERT INTO notes (id) VALUES (?); COMMIT;'],
      ['END TRANSACTION', 'BEGIN; UPDATE notes SET body = ?; END TRANSACTION'],
      ['ROLLBACK / SAVEPOINT / RELEASE', 'SAVEPOINT sp1; ROLLBACK TO sp1; RELEASE sp1'],
      ['EXPLAIN SELECT', 'EXPLAIN SELECT * FROM notes'],
      ['EXPLAIN QUERY PLAN', 'EXPLAIN QUERY PLAN SELECT * FROM notes WHERE id = ?'],
      ['bare VACUUM', 'VACUUM'],
      ['bare VACUUM with semicolon and comments', '/* cleanup */ VACUUM /* done */ ; -- ok'],
      ['PRAGMA user_version read', 'PRAGMA user_version'],
      ['PRAGMA foreign_keys read', 'PRAGMA foreign_keys'],
      ['PRAGMA with comments', '/* lead */ PRAGMA /* mid */ user_version /* tail */;'],
      [
        'string literals containing forbidden words',
        "INSERT INTO notes (body) VALUES ('pragma journal_mode = OFF; attach database ''x''; detach y; load_extension(''z''); vacuum into ''/tmp/a''')",
      ],
      [
        'string literal with pragma_ in WHERE value position',
        "SELECT * FROM notes WHERE kind = 'pragma_database_list' AND tag IN ('attach', 'pragma_table_info')",
      ],
      ['blob literal', "INSERT INTO blobs (data) VALUES (X'DEADBEEF')"],
      ['named bind parameters', 'SELECT * FROM notes WHERE id = :attach AND tag = @pragma_info'],
      ['quoted identifiers', 'SELECT "id", `body`, [label] FROM "notes"'],
      ['comments inside strings', "SELECT '-- not a comment /* also not */' FROM notes"],
      ['quotes inside comments', "/* 'unterminated quote */\n-- 'another quote\nSELECT 1"],
      ['multi-statement DDL + DML', 'CREATE TABLE a (id INT); INSERT INTO a VALUES (1);'],
      ['comment-only trailing after semicolon', 'SELECT 1; -- trailing'],
    ];

    for (const [label, sql] of allowed) {
      test(`allows ${label}`, () => {
        expect(() => assertAddonSqlAllowed(sql)).not.toThrow();
        expect(isAddonSqlAllowed(sql)).toBe(true);
      });
    }
  });

  describe('rejects VACUUM INTO and any VACUUM arguments', () => {
    const rejected: readonly string[] = [
      "VACUUM INTO '/tmp/x'",
      "VACUUM /* comment */ INTO '/tmp/x'",
      "-- comment\nVACUUM\nINTO '/tmp/x'",
      'VACUUM main',
      "VACUUM main INTO '/tmp/x'",
      "SELECT 1; VACUUM INTO '/tmp/x'",
      "EXPLAIN VACUUM INTO '/tmp/x'",
    ];

    for (const sql of rejected) {
      test(`rejects: ${sql.replaceAll('\n', '\\n')}`, () => {
        expect(() => assertAddonSqlAllowed(sql)).toThrow(AddonException);
        expect(isAddonSqlAllowed(sql)).toBe(false);
      });
    }
  });

  describe('rejects unsafe, mutating, schema-qualified, commented, and function-syntax PRAGMAs', () => {
    const rejected: readonly string[] = [
      'PRAGMA main.writable_schema = 1',
      'PRAGMA main.user_version',
      'PRAGMA temp.foreign_keys',
      'PRAGMA writable_schema(1)',
      'PRAGMA user_version(1)',
      'PRAGMA user_version()',
      'PRAGMA user_version = 5',
      '-- c\nPRAGMA user_version = 5',
      '/* comment */ PRAGMA journal_mode = OFF',
      '/* /* */ PRAGMA journal_mode = OFF */',
      'PRAGMA /* c */ writable_schema = 1',
      'PRAGMA journal_mode = WAL',
      'PRAGMA journal_mode',
      'PRAGMA cache_size = -2000',
      'PRAGMA trusted_schema = ON',
      'PRAGMA database_list',
      'PRAGMA "user_version"',
      'PRAGMA [writable_schema] = 1',
      'PRAGMA `writable_schema` = 1',
      "PRAGMA 'writable_schema' = 1",
      'PRAGMA',
      'SELECT 1; PRAGMA journal_mode = OFF',
      'EXPLAIN PRAGMA journal_mode = OFF',
      'EXPLAIN QUERY PLAN PRAGMA writable_schema = 1',
    ];

    for (const sql of rejected) {
      test(`rejects: ${sql.replaceAll('\n', '\\n')}`, () => {
        expect(() => assertAddonSqlAllowed(sql)).toThrow(/PRAGMA/);
        expect(isAddonSqlAllowed(sql)).toBe(false);
      });
    }
  });

  describe('rejects ATTACH, DETACH, load_extension, and pragma_* table-valued functions', () => {
    const rejected: readonly [string, RegExp][] = [
      ["ATTACH DATABASE '/etc/passwd' AS evil", /ATTACH/],
      ["/* c */ ATTACH '/tmp/a' AS a", /ATTACH/],
      ["/* /* */ ATTACH DATABASE '/tmp/pwn' AS p; -- */", /ATTACH/],
      ["SELECT 1; ATTACH DATABASE 'x' AS y", /ATTACH/],
      ['DETACH y', /DETACH/],
      ['DETACH DATABASE main', /DETACH/],
      ["SELECT load_extension('foo')", /load_extension/],
      ["SELECT load_extension/*x*/('foo')", /load_extension/],
      ["SELECT load_extension -- comment\n ('foo')", /load_extension/],
      ['SELECT "load_extension"(\'foo\')', /load_extension/],
      ["SELECT [load_extension]('foo')", /load_extension/],
      ["SELECT `load_extension`('foo')", /load_extension/],
      ['SELECT * FROM pragma_database_list', /pragma_database_list/],
      ["SELECT * FROM pragma_table_info('notes')", /pragma_table_info/],
      ['SELECT * FROM main.pragma_database_list', /pragma_database_list/],
      ['SELECT * FROM "pragma_database_list"', /pragma_database_list/],
      ['SELECT * FROM [pragma_database_list]', /pragma_database_list/],
      ['SELECT * FROM `pragma_database_list`', /pragma_database_list/],
      ["SELECT * FROM 'pragma_database_list'", /pragma_database_list/],
      ["SELECT * FROM ('pragma_database_list')", /pragma_database_list/],
      ["SELECT * FROM main.'pragma_database_list'", /pragma_database_list/],
      ["SELECT * FROM notes JOIN 'pragma_database_list'", /pragma_database_list/],
      ["SELECT * FROM notes, 'pragma_database_list'", /pragma_database_list/],
      [
        'WITH x AS (SELECT * FROM pragma_compile_options) SELECT * FROM x',
        /pragma_compile_options/,
      ],
      ['CREATE VIEW v AS SELECT * FROM pragma_database_list', /pragma_database_list/],
    ];

    for (const [sql, pattern] of rejected) {
      test(`rejects: ${sql.replaceAll('\n', '\\n')}`, () => {
        expect(() => assertAddonSqlAllowed(sql)).toThrow(pattern);
        expect(isAddonSqlAllowed(sql)).toBe(false);
      });
    }
  });

  describe('rejects non-allowlisted statements and malformed/obfuscated SQL', () => {
    const rejected: readonly string[] = [
      'ANALYZE',
      'REINDEX',
      'EXPLAIN',
      'EXPLAIN QUERY PLAN',
      'EXPLAIN EXPLAIN SELECT 1',
      'SELECT 1 /* unterminated comment',
      "SELECT 'unterminated string",
      'SELECT "unterminated identifier',
      'SELECT [unterminated bracket',
      'SELECT `unterminated backtick',
      'SELECT 1\0; ATTACH DATABASE "x" AS y',
      '(SELECT 1)',
    ];

    for (const sql of rejected) {
      test(`rejects: ${sql.replaceAll('\0', '\\0')}`, () => {
        expect(() => assertAddonSqlAllowed(sql)).toThrow(AddonException);
        expect(isAddonSqlAllowed(sql)).toBe(false);
      });
    }
  });
});
