// biome-ignore-all lint/style/noExcessiveLinesPerFile: docs ownership/freshness/link checker in one CLI entry
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const CONTENT = join(ROOT, 'apps/docs/content');
const OWNERSHIP_PATH = join(ROOT, 'apps/docs/ownership.json');
const IGNORED = new Set(['node_modules', 'dist', 'build', 'target', '.git', '.cache', 'coverage', 'out']);
const FENCE = /^\s*(```|~~~)/;

interface OwnershipEntry {
  id: string;
  docs: string[];
  sources: string[];
  fingerprint?: string;
}

interface Ownership {
  version: number;
  entries: OwnershipEntry[];
}

interface Issue {
  kind: string;
  message: string;
}

const args = process.argv.slice(2);
const mode = args[0] === 'refresh' ? 'refresh' : 'check';
const onlyArg = args.indexOf('--only');
const only =
  onlyArg >= 0
    ? new Set((args[onlyArg + 1] ?? '').split(',').map((id) => id.trim()).filter(Boolean))
    : null;

const ownership = JSON.parse(readFileSync(OWNERSHIP_PATH, 'utf8')) as Ownership;
const issues: Issue[] = [];

let gitVisibleFiles: Set<string> | null | undefined;

/**
 * Files tracked by git plus untracked files that are not ignored. Generated
 * ignored copies (for example packages/create-addon/template) exist only after
 * a local build/test run and must not change ownership fingerprints.
 */
function visibleRepoFiles(): Set<string> | null {
  if (gitVisibleFiles !== undefined) {
    return gitVisibleFiles;
  }
  const result = Bun.spawnSync(
    ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: ROOT, stdout: 'pipe', stderr: 'ignore' },
  );
  if (result.exitCode !== 0) {
    gitVisibleFiles = null;
    return null;
  }
  gitVisibleFiles = new Set(
    new TextDecoder()
      .decode(result.stdout)
      .split('\0')
      .filter((file) => file.length > 0),
  );
  return gitVisibleFiles;
}

function scan(pattern: string, cwd: string): string[] {
  const visible = visibleRepoFiles();
  const files = new Bun.Glob(pattern).scanSync({ cwd, onlyFiles: true });
  return [...files]
    .filter((file) => !file.split('/').some((segment) => IGNORED.has(segment)))
    .filter((file) => visible === null || visible.has(relative(ROOT, join(cwd, file))))
    .sort();
}

function fingerprintOf(files: readonly string[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update('\0');
    hash.update(readFileSync(join(ROOT, file)));
    hash.update('\0');
  }
  return hash.digest('hex');
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function headingAnchors(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  let fence: string | null = null;
  for (const line of markdown.split('\n')) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? '```';
      if (fence === null) {
        fence = marker;
      } else if (line.trim().startsWith(fence)) {
        fence = null;
      }
      continue;
    }
    if (fence !== null) {
      continue;
    }
    const match = /^#{2,4}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) {
      continue;
    }
    const text = (match[1] ?? '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/[*_~]/g, '')
      .trim();
    const base = slugify(text) || 'section';
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

function stripCode(markdown: string): string {
  const lines: string[] = [];
  let fence: string | null = null;
  for (const line of markdown.split('\n')) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? '```';
      if (fence === null) {
        fence = marker;
      } else if (line.trim().startsWith(fence)) {
        fence = null;
      }
      lines.push('');
      continue;
    }
    lines.push(fence === null ? line : '');
  }
  return lines.join('\n').replace(/`[^`\n]*`/g, '');
}

function resolveDocTarget(pathPart: string): string | null {
  const clean = pathPart.replace(/^\/+|\/+$/g, '');
  if (clean === '') {
    return join(CONTENT, 'index.md');
  }
  const candidates = [join(CONTENT, `${clean}.md`), join(CONTENT, clean, 'index.md')];
  if (pathPart.endsWith('/')) {
    const dirIndex = join(CONTENT, clean, 'index.md');
    if (existsSync(dirIndex)) {
      return dirIndex;
    }
  }
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function checkDocFile(file: string, markdown: string): void {
  const fm = /^---\n([\s\S]*?)\n---/.exec(markdown);
  if (!fm) {
    issues.push({ kind: 'frontmatter', message: `${file}: missing frontmatter` });
  } else {
    for (const key of ['title', 'description', 'order']) {
      if (!new RegExp(`^${key}:`, 'm').test(fm[1] ?? '')) {
        issues.push({ kind: 'frontmatter', message: `${file}: missing "${key}" frontmatter` });
      }
    }
  }
  if (!/^## /m.test(stripCode(markdown))) {
    issues.push({ kind: 'structure', message: `${file}: no level-2 heading` });
  }
  const text = stripCode(markdown);
  for (const match of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1] ?? '';
    if (/^(https?:|mailto:|\/\/|\/assets\/)/.test(target)) {
      continue;
    }
    const [pathPart = '', anchor] = target.split('#');
    const resolved = pathPart === '' ? join(CONTENT, file) : resolveDocTarget(pathPart);
    if (!resolved) {
      issues.push({ kind: 'link', message: `${file}: broken link ${target}` });
      continue;
    }
    if (anchor) {
      const targetText = readFileSync(resolved, 'utf8');
      if (!headingAnchors(targetText).has(anchor)) {
        issues.push({ kind: 'link', message: `${file}: unknown anchor ${target}` });
      }
    }
  }
}

function validateOwnership(): void {
  const allDocs = scan('**/*.md', CONTENT);
  const owners = new Map<string, string>();
  for (const entry of ownership.entries) {
    const matchedSourceFiles = new Set<string>();
    for (const source of entry.sources) {
      const files = scan(source, ROOT);
      if (files.length === 0) {
        issues.push({
          kind: 'ownership',
          message: `entry "${entry.id}": source pattern matches no files: ${source}`,
        });
      }
      for (const file of files) {
        matchedSourceFiles.add(file);
      }
    }
    for (const glob of entry.docs) {
      const files = scan(glob, CONTENT);
      if (files.length === 0) {
        issues.push({
          kind: 'ownership',
          message: `entry "${entry.id}": docs pattern matches no files: ${glob}`,
        });
      }
      for (const file of files) {
        const previous = owners.get(file);
        if (previous !== undefined) {
          issues.push({
            kind: 'ownership',
            message: `${file}: claimed by both "${previous}" and "${entry.id}"`,
          });
        }
        owners.set(file, entry.id);
      }
    }
  }
  for (const doc of allDocs) {
    if (!owners.has(doc)) {
      issues.push({ kind: 'ownership', message: `unowned doc page: ${doc}` });
    }
    checkDocFile(doc, readFileSync(join(CONTENT, doc), 'utf8'));
  }
}

function entryFingerprint(entry: OwnershipEntry): string {
  const files = new Set<string>();
  for (const source of entry.sources) {
    for (const file of scan(source, ROOT)) {
      // The ownership file itself stores the fingerprints; hashing it would be self-referential.
      if (file !== 'apps/docs/ownership.json') {
        files.add(file);
      }
    }
  }
  return fingerprintOf([...files].sort());
}

validateOwnership();
if (issues.length > 0) {
  process.stderr.write(`docs check: ${issues.length} problem(s)\n`);
  for (const issue of issues.slice(0, 80)) {
    process.stderr.write(`  [${issue.kind}] ${issue.message}\n`);
  }
  if (issues.length > 80) {
    process.stderr.write(`  ... and ${issues.length - 80} more\n`);
  }
  process.exit(1);
}

if (mode === 'refresh') {
  let updated = 0;
  for (const entry of ownership.entries) {
    if (only && !only.has(entry.id)) {
      continue;
    }
    entry.fingerprint = entryFingerprint(entry);
    updated += 1;
  }
  writeFileSync(OWNERSHIP_PATH, `${JSON.stringify(ownership, null, 2)}\n`);
  process.stdout.write(`docs refresh: updated ${updated} ownership fingerprint(s)\n`);
  process.exit(0);
}

const stale: OwnershipEntry[] = [];
for (const entry of ownership.entries) {
  if (entry.fingerprint !== entryFingerprint(entry)) {
    stale.push(entry);
  }
}
if (stale.length > 0) {
  process.stderr.write(`docs check: ${stale.length} stale doc group(s) — source code changed since last review\n`);
  for (const entry of stale) {
    process.stderr.write(`  - ${entry.id}: ${entry.docs.join(', ')}\n`);
  }
  process.stderr.write(
    'Review the affected pages, update them, then stamp the reviewed state with:\n' +
      '  bun run docs:site:refresh                 # all groups\n' +
      '  bun run docs:site:refresh --only <id>     # selected group(s)\n',
  );
  process.exit(1);
}
process.stdout.write(`docs check: ${ownership.entries.length} ownership groups fresh, links and frontmatter valid\n`);
