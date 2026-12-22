import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyChanges, type DeclChange } from './impact-classify.ts';
import { buildGraph, createSpecifierResolver } from './impact-graph.ts';
import { propagateScores, type Reach } from './impact-propagate.ts';
import { createSeedFactory, internalFactor } from './impact-seeds.ts';
import { loadAliasRules, loadWorkspacePackages } from './impact-workspace.ts';

const decay = 0.5;
const floor = 0.05;
const maxDepth = 5;

export interface WorkingTreeChange {
  readonly path: string;
  readonly oldPath?: string;
  readonly status: string;
}

export interface WorkingTreeChanges {
  readonly changed: readonly WorkingTreeChange[];
  readonly untracked: readonly string[];
  /** Every tracked-diff and untracked path, including non-code files. */
  readonly paths: readonly string[];
  readonly deletedPaths: readonly string[];
}

export interface WorkingTreeImpact {
  readonly changedPaths: readonly string[];
  readonly impactedPaths: readonly string[];
  readonly impactedSpecs: readonly string[];
  readonly behaviorChanging: number;
}

const isCode = (path: string) => /\.tsx?$/.test(path) && !path.endsWith('.d.ts');
const isSpecPath = (path: string) => /\.(spec|test)\.tsx?$/.test(path);

const git = (root: string, args: readonly string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd: root });
  return {
    ok: result.exitCode === 0,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
};

export const readWorkingTreeChanges = (root: string): WorkingTreeChanges => {
  const diff = git(root, ['diff', '--name-status', '-M', 'HEAD']);
  if (!diff.ok) {
    throw new Error(`git diff failed: ${diff.stderr.trim()}`);
  }
  const changed: WorkingTreeChange[] = [];
  for (const line of diff.stdout.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const [status, first, second] = line.split('\t');
    if (!status || !first) {
      continue;
    }
    if (status.startsWith('R') && second) {
      changed.push({ path: second, oldPath: first, status: 'R' });
    } else {
      changed.push({ path: first, status: status.charAt(0) });
    }
  }
  const untrackedResult = git(root, ['ls-files', '--others', '--exclude-standard']);
  const untracked = untrackedResult.ok
    ? untrackedResult.stdout.split('\n').filter((path) => path.length > 0)
    : [];
  const paths = [
    ...new Set([
      ...changed.map((entry) => entry.path),
      ...changed.flatMap((entry) => (entry.oldPath === undefined ? [] : [entry.oldPath])),
      ...untracked,
    ]),
  ].sort();
  const deletedPaths = changed.filter((entry) => entry.status === 'D').map((entry) => entry.path);
  return { changed, untracked, paths, deletedPaths };
};

const readAtHead = (root: string, path: string): string | null => {
  const result = git(root, ['show', `HEAD:${path}`]);
  return result.ok ? result.stdout : null;
};

const readWorktree = (root: string, path: string): string | null => {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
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

/**
 * Compute which code files and specs can change behavior because of the
 * current uncommitted working-tree changes.
 */
export const computeWorkingTreeImpact = (input: {
  root: string;
  files: readonly string[];
  changes?: WorkingTreeChanges;
}): WorkingTreeImpact => {
  const { root } = input;
  const changes = input.changes ?? readWorkingTreeChanges(root);
  const edited = changes.changed.filter(
    (entry) => entry.status !== 'D' && isCode(entry.path) && !isSpecPath(entry.path),
  );
  const untracked = changes.untracked.filter(
    (path) => isCode(path) && !isSpecPath(path),
  );
  const classifiable = [
    ...edited.map((entry) => ({
      path: entry.path,
      oldText: entry.status === 'A' ? null : readAtHead(root, entry.oldPath ?? entry.path),
      newText: readWorktree(root, entry.path),
    })),
    ...untracked.map((path) => ({
      path,
      oldText: null,
      newText: readWorktree(root, path),
    })),
  ];

  const changesByFile: Array<{ file: string; change: DeclChange }> = [];
  for (const entry of classifiable) {
    for (const change of classifyChanges(entry.path, entry.oldText, entry.newText)) {
      changesByFile.push({ file: entry.path, change });
    }
  }
  const behaviorChanging = changesByFile.filter((entry) => entry.change.weight > 0);
  if (behaviorChanging.length === 0) {
    return {
      changedPaths: changes.paths,
      impactedPaths: [],
      impactedSpecs: [],
      behaviorChanging: 0,
    };
  }

  const files = input.files.filter(isCode);
  const read = (file: string) => readWorktree(root, file) ?? undefined;
  const aliasRules = loadAliasRules(root);
  const packages = loadWorkspacePackages(root);
  const graph = buildGraph({ files, aliasRules, packages, root, read });
  const resolveSpecifier = createSpecifierResolver(new Set(files), aliasRules, packages, root);
  const seeds = createSeedFactory(resolveSpecifier, read);
  const global = new Map<string, Reach>();

  for (const { file, change } of behaviorChanging) {
    const exported = change.symbol
      ? (graph.modules.get(file)?.exports.has(change.symbol) ?? false)
      : true;
    const effective = exported
      ? change
      : { ...change, weight: change.weight * internalFactor };
    const reach = propagateScores(graph, seeds.seedsFor(graph, file, effective), {
      decay,
      floor,
      maxDepth: exported ? maxDepth : 1,
    });
    mergeReach(global, reach);
  }

  const impactedPaths = [...global.keys()].filter((file) => isCode(file)).sort();
  const impactedSpecs = impactedPaths.filter(isSpecPath);
  return {
    changedPaths: changes.paths,
    impactedPaths,
    impactedSpecs,
    behaviorChanging: behaviorChanging.length,
  };
};
