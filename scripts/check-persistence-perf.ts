import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const repoRoot = join(import.meta.dir, '..');
const serverSrc = join(repoRoot, 'apps/server/src');

const databaseOwners = new Set([
  'apps/server/src/app/infra/org-sqlite/org-sqlite-session.ts',
  'apps/server/src/app/infra/identity-sqlite/identity-sqlite-session.ts',
  'apps/server/src/app/infra/identity-sqlite/identity-user-actor-seed.ts',
  'apps/server/src/app/infra/machine-sqlite/machine-sqlite-session.ts',
  'apps/server/src/app/infra/addons/storage/addon-db.ts',
  'apps/server/src/app/infra/addons/storage/addon-migrations.ts',
  'apps/server/src/app/infra/org-snapshot/org-artifact-writer.ts',
  'apps/server/src/app/infra/org-snapshot/org-artifact-validation.ts',
]);

const kyselyOwners = new Set([
  'apps/server/src/app/infra/persistence/sqlite/bun-sqlite-dialect.ts',
  'apps/server/src/app/infra/persistence/postgres/postgres-dialect.ts',
]);

const persistencePrefixes = [
  'apps/server/src/app/infra/persistence/',
  'apps/server/src/app/infra/org-sqlite/',
  'apps/server/src/app/infra/org-snapshot/',
  'apps/server/src/app/infra/sqlite/',
  'apps/server/src/app/infra/identity-sqlite/',
  'apps/server/src/app/infra/machine-sqlite/',
  'apps/server/src/app/infra/addons/storage/',
  'apps/server/src/app/infra/model-quota/',
] as const;

const postgresDriverPrefixes = [
  'apps/server/src/app/infra/persistence/postgres/',
] as const;

const testFilePattern = /\.(spec|fakes|fixture|test-layout)\.tsx?$/;

interface Rule {
  readonly name: string;
  readonly pattern: RegExp;
  readonly owners?: Set<string>;
  readonly ownerPrefixes?: readonly string[];
}

const rules: readonly Rule[] = [
  { name: 'new Database(', pattern: /new Database\s*\(/, owners: databaseOwners },
  { name: 'new Kysely', pattern: /new Kysely\b/, owners: kyselyOwners },
  {
    name: 'bun:sqlite import',
    pattern: /from ['"]bun:sqlite['"]/,
    ownerPrefixes: persistencePrefixes,
  },
  {
    name: 'pg driver',
    pattern: /from ['"]pg['"]|PostgresDialect/,
    ownerPrefixes: postgresDriverPrefixes,
  },
  {
    name: 'SQLite error or PRAGMA token',
    pattern: /SQLITE_/,
    ownerPrefixes: persistencePrefixes,
  },
  {
    name: 'session dialect',
    pattern: /session\.dialect|provider\.dialect|persistence\.dialect/,
    ownerPrefixes: persistencePrefixes,
  },
  {
    name: 'raw session handle',
    pattern: /session\.sqlite|session\.db/,
    ownerPrefixes: persistencePrefixes,
  },
  {
    name: 'advisory lock',
    pattern: /pg_advisory/,
    ownerPrefixes: persistencePrefixes,
  },
];

const offenses: string[] = [];

const isOwner = (relPath: string, rule: Rule): boolean => {
  if (rule.owners?.has(relPath) === true) {
    return true;
  }
  return rule.ownerPrefixes?.some((prefix) => relPath.startsWith(prefix)) === true;
};

const walk = (absDir: string): void => {
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const absPath = join(absDir, entry.name);
    if (entry.isDirectory()) {
      walk(absPath);
      continue;
    }
    if (!/\.tsx?$/.test(entry.name)) {
      continue;
    }
    const relPath = relative(repoRoot, absPath);
    if (testFilePattern.test(relPath)) {
      continue;
    }
    const lines = readFileSync(absPath, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      for (const rule of rules) {
        if (rule.pattern.test(lines[i]) && !isOwner(relPath, rule)) {
          offenses.push(`${relPath}:${i + 1}: ${rule.name} outside its owner`);
        }
      }
    }
  }
};

walk(serverSrc);

if (offenses.length > 0) {
  console.error(`check-persistence-perf: ${offenses.length} offense(s):`);
  for (const offense of offenses) {
    console.error(offense);
  }
  console.error(
    'One connection per store, one Kysely per handle, and dialect tokens only in persistence adapters: open through the owner module.',
  );
  process.exit(1);
}

console.log('check-persistence-perf: pass');
