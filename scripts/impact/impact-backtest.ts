import { classifyChanges } from './impact-classify.ts';
import { changedBetween, listTree, parentOf, readBlobs, recentCommits } from './impact-git.ts';
import { buildGraph, createSpecifierResolver, type ModuleInfo } from './impact-graph.ts';
import { propagateScores, type Reach } from './impact-propagate.ts';
import { createSeedFactory } from './impact-seeds.ts';
import { inScope, loadAliasRules, loadWorkspacePackages, scopeArgs, scopeLabel } from './impact-workspace.ts';

const decay = 0.5;
const floor = 0.05;
const maxDepth = 5;

const argument = (name: string, fallback: number) => {
  const index = process.argv.indexOf(name);
  if (index === -1) {
    return fallback;
  }
  const parsed = Number(process.argv[index + 1]);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const commitLimit = argument('--commits', 10);
const fileLimit = argument('--max-files', 60);
const cutoff = argument('--cutoff', 0.25);
const verbose = process.argv.includes('--verbose');

const isSource = (path: string) => /\.tsx?$/.test(path) && !path.endsWith('.d.ts');
const isSpecPath = (path: string) => /\.spec\.tsx?$/.test(path);

interface Snapshot {
  readonly files: readonly string[];
  readonly texts: ReadonlyMap<string, string>;
  readonly versions: ReadonlyMap<string, string>;
}

const snapshotOf = (revision: string): Snapshot => {
  const blobs = listTree(revision).filter((blob) => isSource(blob.path) && inScope(blob.path, scopes));
  const texts = readBlobs(revision, blobs);
  const versions = new Map(blobs.map((blob) => [blob.path, blob.sha]));
  return { files: blobs.map((blob) => blob.path), texts, versions };
};

interface CommitResult {
  readonly sha: string;
  readonly subject: string;
  readonly changed: number;
  readonly behaviorChanges: number;
  readonly selected: number;
  readonly selectedSpecs: number;

  readonly hitSpecs: number;
  readonly specRecall: number;
  readonly hasSpecs: boolean;
}

const scopes = scopeArgs(process.argv.slice(2));
const aliasRules = loadAliasRules();
const packages = loadWorkspacePackages();
const parseCache = new Map<string, ModuleInfo>();
const results: CommitResult[] = [];
let skipped = 0;
let noBehavior = 0;

for (const commit of recentCommits(commitLimit)) {
  const parent = parentOf(commit.sha);
  if (!parent) {
    skipped += 1;
    continue;
  }
  const changes = changedBetween(parent, commit.sha).filter((change) => isSource(change.path));
  if (changes.length === 0 || changes.length > fileLimit) {
    skipped += 1;
    continue;
  }

  const before = snapshotOf(parent);
  const after = snapshotOf(commit.sha);
  const graph = buildGraph({
    files: before.files,
    aliasRules,
    packages,
    read: (file) => before.texts.get(file),
    version: (file) => before.versions.get(file),
    parseCache,
  });
  const resolve = createSpecifierResolver(new Set(before.files), aliasRules, packages);
  const seeds = createSeedFactory(resolve, (file) => after.texts.get(file));

  const reach = new Map<string, Reach>();
  let behaviorChanges = 0;
  for (const change of changes) {
    if (change.status === 'D' || change.status === 'A' || isSpecPath(change.path)) {
      continue;
    }
    const oldText = before.texts.get(change.oldPath ?? change.path) ?? null;
    const newText = after.texts.get(change.path) ?? null;
    for (const entry of classifyChanges(change.path, oldText, newText)) {
      if (entry.weight <= 0) {
        continue;
      }
      behaviorChanges += 1;
      const scored = propagateScores(graph, seeds.seedsFor(graph, change.path, entry), {
        decay,
        floor,
        maxDepth,
      });
      for (const [file, value] of scored) {
        const existing = reach.get(file);
        if (!existing || value.score > existing.score) {
          reach.set(file, value);
        }
      }
    }
  }

  if (behaviorChanges === 0) {
    noBehavior += 1;
    continue;
  }

  const seedFiles = new Set(
    changes
      .filter((change) => change.status !== 'A' && change.status !== 'D' && !isSpecPath(change.path))
      .map((change) => change.path),
  );
  const modified = changes.filter((change) => change.status !== 'A' && change.status !== 'D');
  const changedSpecs = modified.filter((change) => isSpecPath(change.path)).map((change) => change.path);
  const predicted = [...reach.entries()]
    .filter(([file, value]) => !seedFiles.has(file) && value.score >= cutoff)
    .map(([file]) => file);
  const predictedSet = new Set(predicted);
  const predictedSpecs = predicted.filter(isSpecPath);
  const hitSpecs = changedSpecs.filter((spec) => predictedSet.has(spec));

  if (verbose) {
    for (const path of changedSpecs.filter((spec) => !predictedSet.has(spec))) {
      console.log(`  ${commit.sha.slice(0, 8)} missed spec ${path}`);
    }
  }

  results.push({
    sha: commit.sha.slice(0, 8),
    subject: commit.subject.slice(0, 56),
    changed: changes.length,
    behaviorChanges,
    selected: predicted.length,
    selectedSpecs: predictedSpecs.length,
    hitSpecs: hitSpecs.length,
    specRecall: changedSpecs.length === 0 ? 0 : hitSpecs.length / changedSpecs.length,
    hasSpecs: changedSpecs.length > 0,
  });
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;

const meanOf = (values: readonly number[]) =>
  values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
const specsEvaluated = results.filter((result) => result.hasSpecs);


console.log('');
console.log(`scope ${scopeLabel(scopes)} | operating point score >= ${cutoff}`);
console.log('sha       chg  beh  pred  predspec  hit  specRecall  subject');
for (const result of results) {
  console.log(
    `${result.sha}  ${String(result.changed).padStart(3)}  ${String(result.behaviorChanges).padStart(3)}  ` +
      `${String(result.selected).padStart(4)}  ${String(result.selectedSpecs).padStart(8)}  ` +
      `${String(result.hitSpecs).padStart(3)}  ${result.specRecall.toFixed(2).padStart(10)}  ${result.subject}`,
  );
}

console.log('');
console.log(`commits evaluated     ${results.length}`);
console.log(`skipped               ${skipped} (root commit, empty diff or > ${fileLimit} files)`);
console.log(`no behavior change    ${noBehavior} (tests, docs, formatting only)`);
console.log(`spec recall (mean)    ${meanOf(specsEvaluated.map((result) => result.specRecall)).toFixed(2)} ` +
  `over ${specsEvaluated.length} commit(s) that changed specs`);
console.log(`tests selected (mean) ${meanOf(results.map((result) => result.selectedSpecs)).toFixed(1)} per commit`);
console.log(`files selected (mean) ${meanOf(results.map((result) => result.selected)).toFixed(1)} per commit`);
console.log('');
console.log('spec recall   = share of the spec files the commit changed that the radius selected');
console.log('hit           = predicted specs that the commit actually changed (precision proxy)');
