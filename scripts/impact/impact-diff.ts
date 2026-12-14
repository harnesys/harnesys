import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyChanges, type DeclChange } from './impact-classify.ts';
import { buildGraph, createSpecifierResolver, type Graph } from './impact-graph.ts';
import { propagateScores, type Reach } from './impact-propagate.ts';
import { createSeedFactory, importOnlyFactor, internalFactor } from './impact-seeds.ts';
import {
  collectScopedFiles,
  inScope,
  loadAliasRules,
  loadWorkspacePackages,
  repoRoot,
  scopeArgs,
  scopeLabel,
  toRepoPath,
} from './impact-workspace.ts';

const decay = 0.5;
const floor = 0.05;
const maxDepth = 5;
const gateWeight = 0.5;
const gateDepth = 1;
const agentMode = process.argv.includes('--agent');
const fullMode = process.argv.includes('--full');
const rowLimit = agentMode ? 8 : fullMode ? 200 : 25;
const scoreCutoff = fullMode ? 0 : 0.15;

const usage = [
  'usage: bun run impact:diff [--agent] [--full]',
  '',
  '  Reads uncommitted changes (git diff against HEAD), classifies every changed',
  '  declaration, computes a weighted radius over the import + DI graph, and lists',
  '  the tests and files whose behavior may change.',
  '',
  '  --agent  compact output for a post-edit hook; exits 1 when a weight >= 0.7',
  '           change has no test within one hop',
  '  --full   print every affected file down to score 0',
  '',
  '  confidence: symbol   a declaration in the file references the changed symbol',
  '              import   the file only imports the changed module',
  '              fallback the symbol is internal or has no consumers; the file itself seeds',
].join('\n');

if (process.argv.includes('--help')) {
  console.log(usage);
  process.exit(0);
}

interface ChangedFile {
  readonly path: string;
  readonly oldPath?: string;
  readonly status: string;
}

interface ScoredChange {
  readonly file: string;
  readonly change: DeclChange;
  readonly reach: ReadonlyMap<string, Reach>;
}

const isCode = (path: string) => /\.tsx?$/.test(path) && !path.endsWith('.d.ts');

const isSpecPath = (path: string) => /\.spec\.tsx?$/.test(path);

const git = (args: readonly string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd: repoRoot });
  return {
    ok: result.exitCode === 0,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
};

const readChangedFiles = (): ChangedFile[] => {
  const result = git(['diff', '--name-status', '-M', 'HEAD']);
  if (!result.ok) {
    throw new Error(`git diff failed: ${result.stderr}`);
  }
  const entries: ChangedFile[] = [];
  for (const line of result.stdout.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const [status, first, second] = line.split('\t');
    if (!status || !first) {
      continue;
    }
    if (status.startsWith('R') && second) {
      entries.push({ path: second, oldPath: first, status: 'R' });
    } else {
      entries.push({ path: first, status: status.charAt(0) });
    }
  }
  return entries;
};

const readUntracked = (): string[] => {
  const result = git(['ls-files', '--others', '--exclude-standard']);
  return result.ok ? result.stdout.split('\n').filter((path) => path.length > 0) : [];
};

const readAtHead = (path: string): string | null => {
  const result = Bun.spawnSync(['git', 'show', `HEAD:${path}`], { cwd: repoRoot });
  return result.exitCode === 0 ? result.stdout.toString() : null;
};

const readWorktree = (path: string): string | null => {
  try {
    return readFileSync(join(repoRoot, path), 'utf8');
  } catch {
    return null;
  }
};

const lastSegment = (member: string) => member.split('.').pop() ?? member;

const detectMoves = (entries: Array<{ file: string; change: DeclChange }>, newFiles: ReadonlySet<string>) => {
  const added = new Map<string, string[]>();
  for (const { file, change } of entries) {
    if (change.kind !== 'added-export' && change.kind !== 'added-member') {
      continue;
    }
    const name = lastSegment(change.member);
    added.set(name, [...(added.get(name) ?? []), file]);
  }
  const texts = new Map<string, string>();
  for (const { file } of entries) {
    if (texts.has(file)) {
      continue;
    }
    texts.set(file, readWorktree(file) ?? '');
  }

  return entries.map(({ file, change }) => {
    if (change.kind !== 'removal') {
      return { file, change };
    }
    const name = lastSegment(change.member);
    const targets = added.get(name) ?? [];
    if (targets.some((target) => target !== file)) {
      return { file, change: { ...change, kind: 'moved' as const, weight: 0 } };
    }
    if (name.length >= 5) {
      const pattern = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      for (const [other, text] of texts) {
        if (other !== file && newFiles.has(other) && pattern.test(text)) {
          return { file, change: { ...change, kind: 'moved' as const, weight: 0 } };
        }
      }
    }
    return { file, change };
  });
};

const mergeReach = (target: Map<string, Reach>, source: ReadonlyMap<string, Reach>) => {
  for (const [file, entry] of source) {
    const existing = target.get(file);
    if (
      !existing ||
      entry.score > existing.score ||
      (entry.score === existing.score && entry.depth < existing.depth)
    ) {
      target.set(file, entry);
    }
  }
};

const rows = (files: readonly string[], reach: ReadonlyMap<string, Reach>, skipped: ReadonlySet<string>) =>
  files
    .filter((file) => !skipped.has(file))
    .sort((left, right) => {
      const byScore = (reach.get(right)?.score ?? 0) - (reach.get(left)?.score ?? 0);
      return byScore !== 0 ? byScore : left.localeCompare(right);
    })
    .map((file) => ({ file, entry: reach.get(file) }));

const renderRows = (entries: Array<{ file: string; entry?: Reach }>) => {
  const lines: string[] = [];
  const visible = entries.filter((item) => (item.entry?.score ?? 0) >= scoreCutoff);
  for (const { file, entry } of visible.slice(0, rowLimit)) {
    const score = (entry?.score ?? 0).toFixed(2);
    const depth = `d${(entry?.depth ?? 0) + 1}`;
    const confidence = (entry?.confidence ?? 'fallback').padEnd(7);
    lines.push(`  ${score}  ${depth.padEnd(3)} ${confidence} ${file}   <- ${entry?.label ?? ''}`);
  }
  if (visible.length > rowLimit) {
    lines.push(`  +${visible.length - rowLimit} more (use --full)`);
  }
  if (entries.length > visible.length) {
    lines.push(`  +${entries.length - visible.length} below score ${scoreCutoff} (use --full)`);
  }
  return lines;
};

const scopes = scopeArgs(process.argv.slice(2));
const toolDir = toRepoPath(import.meta.dir);
const startedAt = performance.now();
const rawChanged = readChangedFiles();
const ownTool = rawChanged.filter((entry) => entry.path.startsWith(`${toolDir}/`));
const allChanged = rawChanged.filter((entry) => !entry.path.startsWith(`${toolDir}/`));
const changed = allChanged.filter((entry) => isCode(entry.path) && inScope(entry.path, scopes));
const outOfScope = allChanged.filter((entry) => isCode(entry.path) && !inScope(entry.path, scopes));
const nonCode = allChanged.filter((entry) => !isCode(entry.path));
const untracked = readUntracked()
  .filter((path) => isCode(path) && inScope(path, scopes) && !path.startsWith(`${toolDir}/`));
const deleted = changed.filter((entry) => entry.status === 'D');
const edited = changed.filter((entry) => entry.status !== 'D');

const changes: Array<{ file: string; change: DeclChange }> = [];
const classifiable = [
  ...edited.filter((entry) => !isSpecPath(entry.path)).map((entry) => ({
    path: entry.path,
    oldText: entry.status === 'A' ? null : readAtHead(entry.oldPath ?? entry.path),
    newText: readWorktree(entry.path),
  })),
  ...untracked
    .filter((path) => !isSpecPath(path))
    .map((path) => ({ path, oldText: null, newText: readWorktree(path) })),
];
for (const entry of classifiable) {
  for (const change of classifyChanges(entry.path, entry.oldText, entry.newText)) {
    changes.push({ file: entry.path, change });
  }
}

const classified = detectMoves(
  changes,
  new Set([
    ...untracked,
    ...edited.filter((entry) => entry.status === 'A').map((entry) => entry.path),
  ]),
);
const behaviorChanging = classified.filter((entry) => entry.change.weight > 0);
const additive = classified.filter((entry) => entry.change.weight === 0);

console.log(
  `diff impact | scope ${scopeLabel(scopes)} | ${edited.length} edited, ${deleted.length} deleted, ` +
    `${untracked.length} untracked, ${nonCode.length} non-code | ` +
    `${behaviorChanging.length} behavior-changing, ${additive.length} additive`,
);
if (ownTool.length > 0) {
  console.log(`note: ${ownTool.length} file(s) of the impact tool itself are ignored`);
}
if (outOfScope.length > 0) {
  console.log(
    `note: ${outOfScope.length} changed code file(s) outside scope are ignored: ` +
      outOfScope
        .slice(0, 5)
        .map((entry) => entry.path)
        .join(', ') + (outOfScope.length > 5 ? ', ...' : ''),
  );
}

if (behaviorChanging.length === 0 && deleted.length === 0) {
  if (!agentMode) {
    for (const { file, change } of additive) {
      console.log(`  additive  ${file}#${change.member} (${change.kind})`);
    }
  }
  if (additive.length === 0) {
    console.log('no behavior-changing difference found (comments, formatting or imports only)');
  }
  process.exit(0);
}

const files: string[] = [];
collectScopedFiles(scopes, files);
const aliasRules = loadAliasRules();
const packages = loadWorkspacePackages();
const read = (file: string) => readWorktree(file) ?? undefined;
const graph = buildGraph({ files, aliasRules, packages, read });
const resolve = createSpecifierResolver(new Set(files), aliasRules, packages);
const seeds = createSeedFactory(resolve, read);
const knownFiles = new Set(files);

const effective = behaviorChanging.map(({ file, change }) => {
  const exported = change.symbol
    ? (graph.modules.get(file)?.exports.has(change.symbol) ?? false)
    : true;
  return exported ? { file, change } : { file, change: { ...change, weight: change.weight * internalFactor } };
});

const global = new Map<string, Reach>();
const scored: ScoredChange[] = [];
for (const { file, change } of effective) {
  const exported = change.symbol
    ? (graph.modules.get(file)?.exports.has(change.symbol) ?? false)
    : true;
  const reach = propagateScores(graph, seeds.seedsFor(graph, file, change), {
    decay,
    floor,
    maxDepth: exported ? maxDepth : 1,
  });
  scored.push({ file, change, reach });
  mergeReach(global, reach);
}

const changedFiles = new Set([
  ...edited.map((entry) => entry.path),
  ...deleted.map((entry) => entry.path),
  ...untracked,
]);
const specs = [...global.keys()].filter(isSpecPath);
const others = [...global.keys()].filter((file) => !isSpecPath(file) && knownFiles.has(file));
const closeSpecs = specs.filter((spec) => (global.get(spec)?.depth ?? 99) <= gateDepth);
const blocking = scored.filter((entry) => {
  const change = entry.change;
  if (change.weight < gateWeight) {
    return false;
  }
  if (change.kind === 'removal' || change.kind === 'moved' || change.kind === 'wiring') {
    return false;
  }
  if (change.member.endsWith('.constructor')) {
    return false;
  }
  if (change.symbol && !(graph.modules.get(entry.file)?.exports.has(change.symbol) ?? false)) {
    const sibling = `${entry.file.replace(/\.tsx?$/, '')}.spec.ts`;
    return !knownFiles.has(sibling);
  }
  const direct = [...entry.reach.entries()]
    .filter(([, reach]) => reach.depth === 0)
    .map(([file]) => file);
  const structural = change.kind === 'signature';
  if (structural && direct.length > 0 && direct.every((file) => changedFiles.has(file))) {
    return false;
  }
  const covered = [...entry.reach.entries()].some(
    ([file, reach]) =>
      isSpecPath(file) && reach.depth <= gateDepth && reach.confidence === 'symbol',
  );
  return !covered;
});
const advisory = blocking.filter((entry) => entry.file.endsWith('.tsx'));
const gating = blocking.filter((entry) => !entry.file.endsWith('.tsx'));

const elapsed = performance.now() - startedAt;

console.log(
  `graph ${graph.modules.size} modules, ${graph.diEdges} DI edges | ${elapsed.toFixed(0)}ms | ` +
    `weights: change x ${decay}/hop, import-only x ${importOnlyFactor}, internal x ${internalFactor}, ` +
    `floor ${floor}, depth ${maxDepth}`,
);

if (agentMode) {
  console.log('');
  console.log(`tests to run (${closeSpecs.length}):`);
  const specRows = renderRows(rows(specs, global, changedFiles));
  console.log(specRows.length > 0 ? specRows.join('\n') : '  none: no test reaches the touched symbols');
  console.log('');
  console.log(`affected files (${others.length}):`);
  const otherRows = renderRows(rows(others, global, changedFiles));
  console.log(otherRows.length > 0 ? otherRows.join('\n') : '  none');
} else {
  console.log('');
  console.log('changed symbols:');
  const symbolRows = [...effective].sort((left, right) => right.change.weight - left.change.weight);
  for (const { file, change } of symbolRows.slice(0, 30)) {
    console.log(`  ${change.weight.toFixed(2)}  ${change.kind.padEnd(12)} ${change.member.padEnd(28)} ${file}`);
  }
  if (symbolRows.length > 30) {
    console.log(`  +${symbolRows.length - 30} more`);
  }

  if (additive.length > 0) {
    console.log('');
    console.log(`additive (no behavior change expected): ${additive.length}`);
    for (const { file, change } of additive.slice(0, 10)) {
      console.log(`  0.00  ${change.kind.padEnd(12)} ${change.member.padEnd(28)} ${file}`);
    }
    if (additive.length > 10) {
      console.log(`  +${additive.length - 10} more`);
    }
  }

  console.log('');
  console.log('files whose behavior may change (not in the diff):');
  const otherRows = renderRows(rows(others, global, changedFiles));
  console.log(otherRows.length > 0 ? otherRows.join('\n') : '  none');

  console.log('');
  console.log('tests to run (ranked):');
  const specRows = renderRows(rows(specs, global, changedFiles));
  console.log(specRows.length > 0 ? specRows.join('\n') : '  none: no test reaches the touched symbols');
}

const renderManual = (entries: ReadonlyArray<{ file: string; change: DeclChange }>) =>
  entries.length === 0
    ? '  none'
    : entries
        .map(
          (entry) =>
            `  ${entry.change.weight.toFixed(2)}  ${entry.change.member} (${entry.change.kind})  ${entry.file}`,
        )
        .join('\n');

console.log('');
console.log(`manual check (weight >= ${gateWeight}, no test within depth ${gateDepth}):`);
console.log(renderManual(gating));
if (advisory.length > 0) {
  console.log('');
  console.log('advisory (.tsx presentation, verify by hand or boot):');
  console.log(renderManual(advisory));
}

if (deleted.length > 0) {
  console.log('');
  console.log('deleted files (consumers resolvable only against the old tree):');
  for (const entry of deleted) {
    console.log(`  ${entry.path}`);
  }
}

if (gating.length > 0) {
  console.log('');
  console.log(
    `GATE: ${gating.length} behavior change(s) of weight >= ${gateWeight} with no test in radius. ` +
      'Add a test or state explicitly why manual verification is enough.',
  );
  process.exit(agentMode ? 1 : 0);
}

if (advisory.length > 0 && agentMode) {
  console.log('');
  console.log(`note: ${advisory.length} .tsx change(s) need a manual or boot check, not a spec`);
}

console.log('');
console.log(
  `gate: pass | confidence scale: symbol ${'>'} import ${'>'} fallback | refs parsed: ${seeds.parsedFiles()} file(s)`,
);
