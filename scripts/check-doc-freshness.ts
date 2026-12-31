// biome-ignore-all lint/style/noExcessiveLinesPerFile: docs ownership/review/link checker in one CLI entry
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const CONTENT = join(ROOT, 'apps/docs/content');
const OWNERSHIP_PATH = join(ROOT, 'apps/docs/ownership.json');
const IGNORED = new Set([
  'node_modules',
  'dist',
  'build',
  'target',
  '.git',
  '.cache',
  'coverage',
  'out',
]);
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

interface ChangedFiles {
  files: string[];
  label: string | null;
}

interface ReviewTrailers {
  ids: Set<string>;
  unknown: string[];
}

const args = process.argv.slice(2);
const modeArg = args[0] === 'stamp' || args[0] === 'refresh' ? args[0] : 'check';
const mode: 'check' | 'stamp' = modeArg === 'stamp' ? 'stamp' : 'check';

function argValue(name: string): string | null {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? null) : null;
}

function hasFlag(name: string): boolean {
  return args.includes(name);
}

function parseIdSet(value: string | null): Set<string> | null {
  if (!value) {
    return null;
  }
  return new Set(
    value
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

const only = parseIdSet(argValue('--only'));
const acks = parseIdSet(argValue('--ack')) ?? new Set<string>();
const commitMsgPath = argValue('--commit-msg');
const baseArg = argValue('--base') ?? process.env.DOCS_BASE_REF ?? null;
const onlyChanged = hasFlag('--changed');
const noReview = hasFlag('--no-review');
const staticOnly = mode === 'check' && noReview;

const ownership = JSON.parse(readFileSync(OWNERSHIP_PATH, 'utf8')) as Ownership;
const issues: Issue[] = [];

let gitVisibleFiles: Set<string> | null | undefined;

function runGit(gitArgs: string[]): { ok: boolean; output: string } {
  const result = Bun.spawnSync(['git', ...gitArgs], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'ignore',
  });
  if (result.exitCode !== 0) {
    return { ok: false, output: '' };
  }
  return { ok: true, output: new TextDecoder().decode(result.stdout) };
}

function gitFileList(gitArgs: string[]): string[] {
  const result = Bun.spawnSync(['git', ...gitArgs], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'ignore',
  });
  if (result.exitCode !== 0) {
    return [];
  }
  return new TextDecoder()
    .decode(result.stdout)
    .split('\0')
    .filter((file) => file.length > 0);
}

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
    for (const source of entry.sources) {
      const files = scan(source, ROOT);
      if (files.length === 0) {
        issues.push({
          kind: 'ownership',
          message: `entry "${entry.id}": source pattern matches no files: ${source}`,
        });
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

function uncommittedChanges(): ChangedFiles {
  const tracked = gitFileList(['diff', '--name-only', '-z', 'HEAD']);
  const untracked = gitFileList(['ls-files', '--others', '--exclude-standard', '-z']);
  const files = [...new Set([...tracked, ...untracked])].filter(Boolean).sort();
  return { files, label: 'working tree' };
}

function stagedChanges(): ChangedFiles {
  const files = gitFileList(['diff', '--cached', '--name-only', '-z', 'HEAD']).sort();
  return { files, label: 'staged changes' };
}

function committedChanges(baseRef: string): ChangedFiles {
  const resolved = runGit(['rev-parse', '--verify', `${baseRef}^{commit}`]);
  if (!resolved.ok) {
    return { files: [], label: null };
  }
  const mergeBase = runGit(['merge-base', baseRef, 'HEAD']);
  const rangeBase = mergeBase.ok ? mergeBase.output.trim() : baseRef;
  const files = gitFileList(['diff', '--name-only', '--diff-filter=ACMR', '-z', `${rangeBase}...HEAD`]);
  return { files: files.sort(), label: baseRef };
}

function resolveChangedFiles(): ChangedFiles {
  if (commitMsgPath) {
    return stagedChanges();
  }
  if (baseArg && baseArg.trim()) {
    const base = baseArg.trim();
    if (/^0+$/.test(base)) {
      return { files: [], label: null };
    }
    return committedChanges(base);
  }
  if (mode === 'stamp' || !process.env.CI) {
    return uncommittedChanges();
  }
  const parent = runGit(['rev-parse', '--verify', 'HEAD~1']);
  if (parent.ok) {
    return committedChanges('HEAD~1');
  }
  return { files: [], label: null };
}

const TEST_SOURCE = /(?:^|\/)[^/]*\.(?:spec|test)\.[cm]?[jt]sx?$/;

function matchesSource(file: string, entry: OwnershipEntry): boolean {
  if (file === 'apps/docs/ownership.json') {
    return false;
  }
  // Test-only changes do not change user-visible behavior.
  if (TEST_SOURCE.test(file)) {
    return false;
  }
  return entry.sources.some((pattern) => new Bun.Glob(pattern).match(file));
}

function writeReviewGuidance(entries: readonly OwnershipEntry[]): void {
  process.stderr.write(
    'How to resolve this from the owning agent:\n' +
      '  - If user-visible behavior changed, edit the owned page under apps/docs/content.\n' +
      '    Document behavior, defaults, limits, errors and UI/API usage only; do not copy\n' +
      '    internal source paths, function/test names, TODOs or changelogs into user docs.\n' +
      '  - If there is no user-visible impact (refactor, tests, styling-only, version bump),\n' +
      '    do not invent doc text. Acknowledge it explicitly and commit the ownership stamp:\n' +
      `      bun run docs:site:stamp --changed --ack ${entries.map((entry) => entry.id).join(',')}\n` +
      '    or add trailers to the commit message:\n' +
      '      Docs-Review: <id> — <short reason>\n',
  );
}

function docsChangedFor(entry: OwnershipEntry, changed: readonly string[]): boolean {
  return changed.some((file) => {
    if (!file.startsWith('apps/docs/content/')) {
      return false;
    }
    const docPath = file.slice('apps/docs/content/'.length);
    return entry.docs.some((pattern) => new Bun.Glob(pattern).match(docPath));
  });
}

function affectedGroups(changed: readonly string[]): OwnershipEntry[] {
  return ownership.entries
    .filter((entry) => changed.some((file) => matchesSource(file, entry)))
    .sort((left, right) => left.id.localeCompare(right.id));
}

function parseTrailers(text: string): ReviewTrailers {
  const ids = new Set<string>();
  const unknown: string[] = [];
  const validIds = new Set(ownership.entries.map((entry) => entry.id));
  for (const rawLine of text.split(/\r?\n/)) {
    const match = /^Docs-Review:\s*([A-Za-z0-9-]+)(?:\s*(?:[—–:-]\s*(\S.*)))?$/.exec(
      rawLine.trim(),
    );
    if (!match) {
      continue;
    }
    const id = match[1] ?? '';
    if (!id) {
      continue;
    }
    if (validIds.has(id)) {
      ids.add(id);
    } else {
      unknown.push(id);
    }
  }
  return { ids, unknown };
}

function collectTrailers(changed: ChangedFiles): ReviewTrailers {
  if (commitMsgPath) {
    if (!existsSync(commitMsgPath)) {
      return { ids: new Set(), unknown: [] };
    }
    return parseTrailers(readFileSync(commitMsgPath, 'utf8'));
  }
  if (baseArg && baseArg.trim() && !/^0+$/.test(baseArg.trim()) && changed.label) {
    const log = runGit(['log', '--format=%B%x00', `${baseArg.trim()}..HEAD`]);
    if (log.ok) {
      const merged = parseTrailers(log.output.replace(/\0/g, '\n'));
      return merged;
    }
  }
  return { ids: new Set(), unknown: [] };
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

if (modeArg === 'refresh') {
  process.stderr.write(
    'docs refresh was replaced by diff-based review stamps:\n' +
      '  bun run docs:site:stamp --changed            # stamp only changed groups\n' +
      '  bun run docs:site:stamp --only <ids>         # stamp selected reviewed groups\n',
  );
  process.exit(1);
}

if (staticOnly) {
  process.stdout.write('docs check: ownership, links and frontmatter valid (review skipped)\n');
  process.exit(0);
}

const changed = resolveChangedFiles();
const affected = affectedGroups(changed.files);

if (mode === 'stamp') {
  const trailers = collectTrailers(changed);
  let targets: OwnershipEntry[];
  if (only) {
    targets = ownership.entries.filter((entry) => only.has(entry.id));
    const missing = [...only].filter((id) => !ownership.entries.some((entry) => entry.id === id));
    for (const id of missing) {
      issues.push({ kind: 'stamp', message: `unknown ownership group: ${id}` });
    }
  } else if (onlyChanged) {
    targets = affected;
  } else {
    issues.push({ kind: 'stamp', message: 'use --changed or --only <ids>' });
    targets = [];
  }

  const blocked: OwnershipEntry[] = [];
  let updated = 0;
  for (const entry of targets) {
    const allowed =
      Boolean(only) ||
      docsChangedFor(entry, changed.files) ||
      acks.has(entry.id) ||
      trailers.ids.has(entry.id) ||
      entry.fingerprint === entryFingerprint(entry);
    if (!allowed) {
      blocked.push(entry);
      continue;
    }
    entry.fingerprint = entryFingerprint(entry);
    updated += 1;
  }

  if (blocked.length > 0) {
    process.stderr.write(`docs stamp: ${blocked.length} changed group(s) have no docs update:\n`);
    for (const entry of blocked) {
      process.stderr.write(`  - ${entry.id}: ${entry.docs.join(', ')}\n`);
    }
    writeReviewGuidance(blocked);
    process.exit(1);
  }
  if (issues.length > 0) {
    for (const issue of issues) {
      process.stderr.write(`[${issue.kind}] ${issue.message}\n`);
    }
    process.exit(1);
  }
  if (onlyChanged && changed.files.length === 0) {
    process.stdout.write('docs stamp: no changed files; nothing to stamp\n');
    process.exit(0);
  }
  writeFileSync(OWNERSHIP_PATH, `${JSON.stringify(ownership, null, 2)}\n`);
  process.stdout.write(`docs stamp: updated ${updated} ownership fingerprint(s)\n`);
  process.exit(0);
}

const trailers = collectTrailers(changed);
for (const id of trailers.unknown) {
  issues.push({ kind: 'review', message: `Docs-Review references unknown group: ${id}` });
}
const unresolved: OwnershipEntry[] = [];
for (const entry of affected) {
  const docsChanged = docsChangedFor(entry, changed.files);
  const fingerprintFresh = entry.fingerprint === entryFingerprint(entry);
  const acknowledged = trailers.ids.has(entry.id) || acks.has(entry.id);
  if (!docsChanged && !fingerprintFresh && !acknowledged) {
    unresolved.push(entry);
  }
}

if (issues.length > 0) {
  for (const issue of issues) {
    process.stderr.write(`[${issue.kind}] ${issue.message}\n`);
  }
  process.exit(1);
}

if (unresolved.length > 0) {
  process.stderr.write(
    `docs check: ${unresolved.length} changed doc group(s) need a review (${changed.label ?? 'changes'}):\n`,
  );
  for (const entry of unresolved) {
    process.stderr.write(`  - ${entry.id}: ${entry.docs.join(', ')}\n`);
  }
  writeReviewGuidance(unresolved);
  process.exit(1);
}

if (changed.files.length === 0) {
  process.stdout.write(
    `docs check: ${ownership.entries.length} ownership groups valid, links and frontmatter valid\n`,
  );
} else {
  process.stdout.write(
    `docs check: ${affected.length} changed group(s) reviewed/fresh, links and frontmatter valid\n`,
  );
}
