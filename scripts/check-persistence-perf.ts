import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const repoRoot = join(import.meta.dir, '..');
const serverSrc = join(repoRoot, 'apps/server/src');

const databaseOwners = new Set([
  'apps/server/src/app/infra/org-sqlite/org-sqlite-session.ts',
  'apps/server/src/app/infra/identity-sqlite/identity-sqlite-session.ts',
  'apps/server/src/app/infra/machine-sqlite/machine-sqlite-session.ts',
  'apps/server/src/app/infra/addons/storage/addon-db.ts',
  'apps/server/src/app/infra/addons/storage/addon-migrations.ts',
]);

const kyselyOwners = new Set([
  'apps/server/src/app/infra/persistence/sqlite/bun-sqlite-dialect.ts',
  'apps/server/src/app/infra/persistence/postgres/postgres-dialect.ts',
]);

const testFilePattern = /\.(spec|fakes|fixture|test-layout)\.tsx?$/;

interface Rule {
  readonly name: string;
  readonly pattern: RegExp;
  readonly owners: Set<string>;
}

const rules: readonly Rule[] = [
  { name: 'new Database(', pattern: /new Database\s*\(/, owners: databaseOwners },
  { name: 'new Kysely', pattern: /new Kysely\b/, owners: kyselyOwners },
];

const offenses: string[] = [];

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
        if (rule.pattern.test(lines[i]) && !rule.owners.has(relPath)) {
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
  console.error('One connection per store and one Kysely per handle: open through the owner module.');
  process.exit(1);
}

console.log('check-persistence-perf: pass');
