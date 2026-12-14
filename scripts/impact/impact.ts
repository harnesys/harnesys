import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { collectDeclarations } from './impact-classify.ts';
import { buildGraph, createSpecifierResolver, type Graph } from './impact-graph.ts';
import { createSeedFactory } from './impact-seeds.ts';
import { reverseClosure, symbolConsumers } from './impact-propagate.ts';
import {
  collectScopedFiles,
  loadAliasRules,
  loadWorkspacePackages,
  positionalArgs,
  repoRoot,
  scopeArgs,
  scopeLabel,
  toRepoPath,
} from './impact-workspace.ts';

interface ImpactInput {
  readonly file: string;
  readonly symbol?: string;
  readonly mode: 'surface' | 'internal';
}

interface SpecEntry {
  readonly file: string;
  readonly depth: number;
}

const isSpecPath = (path: string) => /\.spec\.tsx?$/.test(path);

const parseInput = (raw: string): ImpactInput => {
  const mode: ImpactInput['mode'] = raw.endsWith(':internal') ? 'internal' : 'surface';
  const withoutMode = raw.replace(/:(surface|internal)$/, '');
  const hashIndex = withoutMode.lastIndexOf('#');
  if (hashIndex === -1) {
    return { file: withoutMode, mode };
  }
  return { file: withoutMode.slice(0, hashIndex), symbol: withoutMode.slice(hashIndex + 1), mode };
};

const resolveInputPath = (raw: string): string => {
  const absolute = resolve(process.cwd(), raw);
  const repoPath = toRepoPath(absolute);
  if (repoPath.startsWith('..')) {
    return toRepoPath(resolve(repoRoot, raw));
  }
  return repoPath;
};

const parseArgs = (argv: readonly string[]): ImpactInput[] => {
  if (argv.length === 0) {
    console.error(
      'usage: bun run impact <path>[#Symbol][:internal] ...\n' +
        '  path is repo-relative; default mode is surface (full reverse closure),\n' +
        '  :internal limits the report to direct consumers and the symbol own spec.',
    );
    process.exit(1);
  }
  return argv.map(parseInput);
};

const siblingSpecs = (file: string, knownFiles: ReadonlySet<string>) => {
  const base = file.replace(/\.tsx?$/, '');
  return [`${base}.spec.ts`, `${base}.spec.tsx`].filter(
    (path) => path !== file && knownFiles.has(path),
  );
};

const groupByDirectory = (entries: readonly SpecEntry[], limit: number) => {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const dir = dirname(entry.file);
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((left, right) => right[1] - left[1]);
  const visible = sorted.slice(0, limit);
  return { visible, hidden: sorted.length - visible.length };
};

const renderSpecList = (entries: readonly SpecEntry[]) => {
  if (entries.length === 0) {
    return ['  specs         0  (no test reaches this path: add one or verify by hand)'];
  }
  const close = entries.filter((entry) => entry.depth <= 2);
  const deep = entries.filter((entry) => entry.depth > 2);
  const lines = [
    `  specs         ${close.length} close (depth <= 2) + ${deep.length} structural (depth > 2)`,
  ];
  for (const entry of close) {
    lines.push(`    ${entry.file}`);
  }
  if (close.length === 0) {
    lines.push('  no close-path test: the only coverage is structural reachability');
  }
  return lines;
};

let failed = false;

interface ReferenceCheck {
  readonly confirmed: (consumer: string, target: string, symbol: string | undefined) => boolean;
}

const renderInput = (
  input: ImpactInput,
  graph: Graph,
  knownFiles: ReadonlySet<string>,
  references: ReferenceCheck,
) => {
  const lines: string[] = [];
  lines.push(`── ${input.file}${input.symbol ? `#${input.symbol}` : ''}  [${input.mode}]`);

  if (!knownFiles.has(input.file)) {
    failed = true;
    lines.push('  ERROR: file is not in the scanned module graph (typo, generated or out-of-root path)');
    return lines;
  }

  const moduleInfo = graph.modules.get(input.file);
  if (input.symbol && moduleInfo && !moduleInfo.exports.has(input.symbol)) {
    const text = readFileSync(join(repoRoot, input.file), 'utf8');
    if (!collectDeclarations(input.file, text).has(input.symbol)) {
      failed = true;
      const known = [...moduleInfo.exports].sort();
      lines.push(`  ERROR: "${input.symbol}" is not declared in this module`);
      lines.push(`  exports: ${known.slice(0, 12).join(', ')}${known.length > 12 ? ', ...' : ''}`);
      return lines;
    }
    lines.push('  note: symbol is not exported; consumers are matched at module level');
  }

  const candidates = symbolConsumers(graph, input.file, input.symbol);
  const unconfirmed = new Set<string>();
  const direct = new Set<string>();
  for (const consumer of candidates) {
    if (!input.symbol) {
      direct.add(consumer);
      continue;
    }
    if (references.confirmed(consumer, input.file, input.symbol)) {
      direct.add(consumer);
    } else {
      unconfirmed.add(consumer);
    }
  }
  const implementors = new Set<string>();
  for (const importer of direct) {
    if (input.symbol && graph.modules.get(importer)?.heritage.includes(input.symbol)) {
      implementors.add(importer);
    }
  }

  lines.push(`  direct        ${direct.size}`);
  for (const file of [...direct].sort()) {
    lines.push(`    ${file}`);
  }
  if (unconfirmed.size > 0) {
    lines.push(`  unconfirmed   ${unconfirmed.size}  (imports the module, no reference to the symbol)`);
    for (const file of [...unconfirmed].sort()) {
      lines.push(`    ${file}`);
    }
  }
  if (input.symbol) {
    lines.push(`  implementors  ${implementors.size}`);
    for (const file of [...implementors].sort()) {
      lines.push(`    ${file}`);
    }
    if (direct.size === 0) {
      lines.push('  WARN: nothing imports this symbol by name; there is no consumer path to walk');
    }
  }

  const roots = input.symbol ? [...direct] : [input.file];
  const closure = reverseClosure(graph, roots);
  const closureFiles = [...closure.keys()].filter((file) => !isSpecPath(file) && file !== input.file);
  const transitive =
    input.mode === 'surface' ? closureFiles.filter((file) => !direct.has(file)) : [];
  const depthCounts = new Map<number, number>();
  for (const file of transitive) {
    const depth = closure.get(file) ?? 0;
    depthCounts.set(depth, (depthCounts.get(depth) ?? 0) + 1);
  }
  const shallow = transitive
    .filter((file) => (closure.get(file) ?? 0) <= 2)
    .map((file) => ({ file, depth: closure.get(file) ?? 0 }));

  lines.push(
    `  transitive    ${transitive.length}${input.mode === 'internal' ? '  (internal: closure not expanded)' : ''}`,
  );
  for (const depth of [...depthCounts.keys()].sort((left, right) => left - right)) {
    lines.push(`    depth ${depth}  ${depthCounts.get(depth)}`);
  }
  const { visible, hidden } = groupByDirectory(shallow, 6);
  for (const [dir, count] of visible) {
    lines.push(`    ${String(count).padStart(4)} ${dir}`);
  }
  if (hidden > 0) {
    lines.push(`    +${hidden} more directories at depth <= 2`);
  }

  const specCandidates = input.mode === 'surface' ? [...closure.keys()] : [input.file, ...direct];
  const specEntries = [...new Set([...specCandidates, ...siblingSpecs(input.file, knownFiles)])]
    .filter((file) => isSpecPath(file))
    .map((file) => ({ file, depth: closure.get(file) ?? 0 }))
    .sort((left, right) => left.depth - right.depth || left.file.localeCompare(right.file));
  lines.push(...renderSpecList(specEntries));

  return lines;
};

const startedAt = performance.now();
const scopes = scopeArgs(process.argv.slice(2));
const inputs = parseArgs(positionalArgs(process.argv.slice(2))).map((input) => ({
  ...input,
  file: resolveInputPath(input.file),
}));

const files: string[] = [];
const scanStarted = performance.now();
collectScopedFiles(scopes, files);
const scanMs = performance.now() - scanStarted;
const graphStarted = performance.now();
const aliasRules = loadAliasRules();
const packages = loadWorkspacePackages();
const graph = buildGraph({
  files,
  aliasRules,
  packages,
  read: (file) => readFileSync(join(repoRoot, file), 'utf8'),
});
const graphMs = performance.now() - graphStarted;
const knownFiles = new Set(files);
const resolver = createSpecifierResolver(knownFiles, aliasRules, packages);
const referenceFactory = createSeedFactory(
  (file, spec) => resolver(file, spec),
  (file) => {
    try {
      return readFileSync(join(repoRoot, file), 'utf8');
    } catch {
      return undefined;
    }
  },
);
const references: ReferenceCheck = {
  confirmed: (consumer, target, symbol) => {
    if (!symbol) {
      return true;
    }
    return referenceFactory.referenceVia(graph, consumer, target, symbol) !== undefined;
  },
};
const elapsedMs = performance.now() - startedAt;

const edgeCount = [...graph.modules.values()].reduce((total, info) => total + info.imports.length, 0);
console.log(
  `impact: ${inputs.length} input(s) | scope ${scopeLabel(scopes)} | ${files.length} modules | ` +
    `${edgeCount} import edges | ` +
    `${graph.diEdges} DI edges | ${elapsedMs.toFixed(0)}ms (scan ${scanMs.toFixed(0)}, graph ${graphMs.toFixed(0)})`,
);
console.log(
  `unresolved: ${graph.unresolvedSpecifiers} relative specifier(s), ${graph.diUnresolved} provide/useClass pair(s) ` +
    'could not be resolved statically; not covered at all: EventBus topic strings, dynamic import(), route/command ids',
);

for (const input of inputs) {
  console.log('');
  for (const line of renderInput(input, graph, knownFiles, references)) {
    console.log(line);
  }
}

if (failed) {
  process.exit(1);
}
