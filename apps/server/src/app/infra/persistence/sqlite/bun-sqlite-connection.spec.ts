import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { CompiledQuery } from 'kysely';
import { BunSqliteConnection } from './bun-sqlite-connection.ts';
import { createBunSqliteKysely } from './bun-sqlite-dialect.ts';

interface ProbeDb {
  items: {
    id: string;
    value: number;
  };
}

describe('BunSqliteConnection prepared statement LRU cache', () => {
  test('reuses cached statements across repeated executions and parameter bindings', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec('CREATE TABLE items (id TEXT PRIMARY KEY, value INTEGER NOT NULL)');
    let prepareCalls = 0;
    const originalPrepare = sqlite.prepare.bind(sqlite);
    sqlite.prepare = ((sql: string) => {
      prepareCalls += 1;
      return originalPrepare(sql);
    }) as typeof sqlite.prepare;

    const conn = new BunSqliteConnection(sqlite, 4);
    try {
      const insertSql = 'INSERT INTO items (id, value) VALUES (?, ?)';
      const selectSql = 'SELECT id, value FROM items WHERE id = ?';

      await conn.executeQuery(CompiledQuery.raw(insertSql, ['a', 1]));
      await conn.executeQuery(CompiledQuery.raw(insertSql, ['b', 2]));
      const first = await conn.executeQuery<{ id: string; value: number }>(
        CompiledQuery.raw(selectSql, ['a']),
      );
      const second = await conn.executeQuery<{ id: string; value: number }>(
        CompiledQuery.raw(selectSql, ['b']),
      );

      expect(first.rows).toEqual([{ id: 'a', value: 1 }]);
      expect(second.rows).toEqual([{ id: 'b', value: 2 }]);
      expect(prepareCalls).toBe(2);
      expect(conn.cachedStatementCount).toBe(2);
    } finally {
      conn.dispose();
      sqlite.close(true);
    }
  });

  test('evicts and finalizes least-recently-used statements when capacity is exceeded', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec('CREATE TABLE items (id TEXT PRIMARY KEY, value INTEGER NOT NULL)');
    sqlite.exec("INSERT INTO items (id, value) VALUES ('a', 1), ('b', 2), ('c', 3)");

    const preparedSql: string[] = [];
    const finalizedSql: string[] = [];
    const originalPrepare = sqlite.prepare.bind(sqlite);
    sqlite.prepare = ((sql: string) => {
      preparedSql.push(sql);
      const stmt = originalPrepare(sql);
      const originalFinalize = stmt.finalize.bind(stmt);
      stmt.finalize = (() => {
        finalizedSql.push(sql);
        originalFinalize();
      }) as typeof stmt.finalize;
      return stmt;
    }) as typeof sqlite.prepare;

    const conn = new BunSqliteConnection(sqlite, 2);
    const sqlA = "SELECT value FROM items WHERE id = 'a'";
    const sqlB = "SELECT value FROM items WHERE id = 'b'";
    const sqlC = "SELECT value FROM items WHERE id = 'c'";
    try {
      await conn.executeQuery(CompiledQuery.raw(sqlA));
      await conn.executeQuery(CompiledQuery.raw(sqlB));
      // Touch sqlA so sqlB becomes least recently used.
      await conn.executeQuery(CompiledQuery.raw(sqlA));
      await conn.executeQuery(CompiledQuery.raw(sqlC));

      expect(conn.cachedStatementCount).toBe(2);
      expect(finalizedSql).toEqual([sqlB]);

      // sqlA must still be cached (no re-prepare).
      await conn.executeQuery(CompiledQuery.raw(sqlA));
      expect(preparedSql).toEqual([sqlA, sqlB, sqlC]);
    } finally {
      conn.dispose();
      expect(conn.cachedStatementCount).toBe(0);
      expect(finalizedSql).toEqual([sqlB, sqlC, sqlA]);
      sqlite.close(true);
    }
  });

  test('kysely.destroy() finalizes all cached statements so strict sqlite.close(true) succeeds', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec('CREATE TABLE items (id TEXT PRIMARY KEY, value INTEGER NOT NULL)');
    const kysely = createBunSqliteKysely<ProbeDb>(sqlite);

    await kysely.insertInto('items').values({ id: 'x', value: 42 }).execute();
    const row = await kysely
      .selectFrom('items')
      .selectAll()
      .where('id', '=', 'x')
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ id: 'x', value: 42 });

    await kysely.destroy();
    expect(() => sqlite.close(true)).not.toThrow();
  });

  test('evicts failed cached statements cleanly and finalizes streaming queries on early exit', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec('CREATE TABLE items (id TEXT PRIMARY KEY, value INTEGER NOT NULL)');
    const conn = new BunSqliteConnection(sqlite, 4);
    try {
      const insertSql = 'INSERT INTO items (id, value) VALUES (?, ?)';
      await conn.executeQuery(CompiledQuery.raw(insertSql, ['dup', 1]));
      await expect(conn.executeQuery(CompiledQuery.raw(insertSql, ['dup', 2]))).rejects.toThrow();
      expect(conn.cachedStatementCount).toBe(0);

      // Next valid insert re-prepares and succeeds cleanly.
      await conn.executeQuery(CompiledQuery.raw(insertSql, ['ok', 2]));
      expect(conn.cachedStatementCount).toBe(1);

      const seen: number[] = [];
      for await (const chunk of conn.streamQuery<{ value: number }>(
        CompiledQuery.raw('SELECT value FROM items ORDER BY value'),
      )) {
        seen.push(chunk.rows[0]?.value ?? -1);
        break;
      }
      expect(seen).toEqual([1]);
    } finally {
      conn.dispose();
      sqlite.close(true);
    }
  });
});
