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
  /** Resolved base ref when comparing against a commit instead of HEAD. */
  readonly baseRef?: string;
}

export interface WorkingTreeImpact {
  readonly changedPaths: readonly string[];
  readonly impactedPaths: readonly string[];
  readonly impactedSpecs: readonly string[];
  readonly deletedPaths: readonly string[];
  readonly behaviorChanging: number;
}

export interface WorkingTreeChangeOptions {
  /** Compare against this ref (merge-base when given) instead of HEAD. */
  readonly baseRef?: string;
  /** Only consider changed paths under these repo-relative prefixes. */
  readonly scopes?: readonly string[];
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

const normalizeScope = (scope: string) => scope.replace(/^\.\//, '').replace(/\/+$/, '');

export const pathInScopes = (path: string, scopes: readonly string[]): boolean => {
  if (scopes.length === 0) {
    return true;
  }
  return scopes.some((scope) => path === scope || path.startsWith(`${scope}/`));
};

/**
 * Resolve a user-supplied base ref to a merge base with HEAD so changes
 * committed on main after a branch forked are not treated as branch changes.
 */
export const resolveWorkingTreeBase = (root: string, ref: string): string => {
  const verify = git(root, ['rev-parse', '--verify', `${ref}^{commit}`]);
  if (!verify.ok) {
    throw new Error(`unknown git ref "${ref}"`);
  }
  const mergeBase = git(root, ['merge-base', ref, 'HEAD']);
  return mergeBase.ok ? mergeBase.stdout.trim() : ref;
};

export const readWorkingTreeChanges = (
  root: string,
  options: WorkingTreeChangeOptions = {},
): WorkingTreeChanges => {
  const baseRef =
    options.baseRef !== undefined && options.baseRef.trim().length > 0
      ? resolveWorkingTreeBase(root, options.baseRef.trim())
      : 'HEAD';
  const scopes = (options.scopes ?? []).map(normalizeScope).filter((scope) => scope.length > 0);
  const diff = git(root, ['diff', '--name-status', '-M', baseRef]);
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
  const scopedChanged = changed.filter(
    (entry) =>
      pathInScopes(entry.path, scopes) ||
      (entry.oldPath !== undefined && pathInScopes(entry.oldPath, scopes)),
  );
  const scopedUntracked = untracked.filter((path) => pathInScopes(path, scopes));
  const paths = [
    ...new Set([
      ...scopedChanged.map((entry) => entry.path),
      ...scopedChanged.flatMap((entry) => (entry.oldPath === undefined ? [] : [entry.oldPath])),
      ...scopedUntracked,
    ]),
  ].sort();
  const deletedPaths = scopedChanged
    .filter((entry) => entry.status === 'D')
    .map((entry) => entry.path);
  return {
    changed: scopedChanged,
    untracked: scopedUntracked,
    paths,
    deletedPaths,
    ...(baseRef === 'HEAD' ? {} : { baseRef }),
  };
};

const readAtRef = (root: string, ref: string, path: string): string | null => {
  const result = git(root, ['show', `${ref}:${path}`]);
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
  options?: WorkingTreeChangeOptions;
}): WorkingTreeImpact => {
  const { root } = input;
  const changes = input.changes ?? readWorkingTreeChanges(root, input.options);
  const scopes = (input.options?.scopes ?? [])
    .map(normalizeScope)
    .filter((scope) => scope.length > 0);
  const baseRef =
    input.options?.baseRef !== undefined && input.options.baseRef.trim().length > 0
      ? resolveWorkingTreeBase(root, input.options.baseRef.trim())
      : (changes.baseRef ?? 'HEAD');
  const edited = changes.changed.filter(
    (entry) =>
      entry.status !== 'D' &&
      pathInScopes(entry.path, scopes) &&
      isCode(entry.path) &&
      !isSpecPath(entry.path),
  );
  const untracked = changes.untracked.filter(
    (path) => pathInScopes(path, scopes) && isCode(path) && !isSpecPath(path),
  );
  const classifiable = [
    ...edited.map((entry) => ({
      path: entry.path,
      oldText: entry.status === 'A' ? null : readAtRef(root, baseRef, entry.oldPath ?? entry.path),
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
  const scopedChangedPaths = changes.paths.filter((path) => pathInScopes(path, scopes));
  const scopedDeletedPaths = changes.deletedPaths.filter((path) => pathInScopes(path, scopes));
  if (behaviorChanging.length === 0) {
    return {
      changedPaths: scopedChangedPaths,
      impactedPaths: [],
      impactedSpecs: [],
      deletedPaths: scopedDeletedPaths,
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
    changedPaths: scopedChangedPaths,
    impactedPaths,
    impactedSpecs,
    deletedPaths: scopedDeletedPaths,
    behaviorChanging: behaviorChanging.length,
  };
};
