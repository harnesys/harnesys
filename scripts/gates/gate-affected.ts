import type { GateDefinition, InputSpec } from './gate-types.ts';

export interface AffectedInput {
  readonly changedPaths: readonly string[];
  readonly impactedPaths: readonly string[];
  readonly impactedSpecs: readonly string[];
  readonly deletedPaths?: readonly string[];
}

export interface AffectedSelection {
  readonly selected: readonly GateDefinition[];
  readonly skipped: readonly GateDefinition[];
  readonly affectedSpecCount: number;
}

const isCodeFile = (path: string) => /\.(ts|tsx)$/.test(path);
const isSpecPath = (path: string) => /\.(spec|test)\.tsx?$/.test(path);

const normalizePath = (path: string) => path.replace(/^\.\//, '').replace(/\/+$/, '');

interface PathCoverage {
  readonly files: ReadonlySet<string>;
  readonly dirs: ReadonlySet<string>;
}

const coverageOf = (paths: readonly string[]): PathCoverage => {
  const files = new Set<string>();
  const dirs = new Set<string>();
  for (const path of paths) {
    files.add(path);
    let index = path.lastIndexOf('/');
    while (index > 0) {
      dirs.add(path.slice(0, index));
      index = path.lastIndexOf('/', index - 1);
    }
  }
  return { files, dirs };
};

const covers = (coverage: PathCoverage, path: string): boolean =>
  coverage.files.has(path) || coverage.dirs.has(path);

const inputCovers = (
  input: InputSpec,
  all: PathCoverage,
  nonCode: PathCoverage,
): boolean => covers(input.kind === 'non-code' ? nonCode : all, normalizePath(input.path));

export const narrowTestGate = (
  gate: GateDefinition,
  affectedSpecs: ReadonlySet<string>,
): GateDefinition => {
  const roots = gate.dependencyRoots;
  if (roots === undefined || roots.length === 0) {
    return gate;
  }
  const kept = roots.filter((spec) => affectedSpecs.has(spec));
  if (kept.length === 0 || kept.length === roots.length) {
    return gate;
  }
  const keptSet = new Set(kept);
  const rootSet = new Set(roots);
  return {
    ...gate,
    title: `${gate.title} (${kept.length}/${roots.length} affected specs)`,
    command: ['bun', 'test', '--timeout=30000', ...kept],
    inputs: gate.inputs.filter((input) => !rootSet.has(input.path) || keptSet.has(input.path)),
    dependencyRoots: kept,
  };
};

export const selectAffectedGates = (
  gates: readonly GateDefinition[],
  affected: AffectedInput,
): AffectedSelection => {
  const deletedPaths = affected.deletedPaths ?? [];
  const directAll = coverageOf([...affected.changedPaths, ...deletedPaths]);
  const directNonCode = coverageOf([
    ...affected.changedPaths.filter((path) => !isCodeFile(path)),
    ...deletedPaths,
  ]);
  const deletedCoverage = coverageOf(deletedPaths);
  const combinedPaths = [
    ...new Set([
      ...affected.changedPaths,
      ...affected.impactedPaths,
      ...affected.impactedSpecs,
    ]),
  ];
  const combinedAll = coverageOf(combinedPaths);
  const combinedNonCode = coverageOf(combinedPaths.filter((path) => !isCodeFile(path)));
  const affectedSpecs = new Set<string>([
    ...affected.impactedSpecs,
    ...affected.changedPaths.filter(isSpecPath),
  ]);

  const selected: GateDefinition[] = [];
  const skipped: GateDefinition[] = [];
  for (const gate of gates) {
    const isLint = gate.group === 'lint';
    const specPaths = new Set(gate.dependencyRoots ?? []);
    let hitSpec = false;
    let hitOther = false;
    for (const input of gate.inputs) {
      const hit = isLint
        ? inputCovers(input, directAll, directNonCode)
        : input.kind === 'non-code' && deletedPaths.length > 0
          ? inputCovers(input, combinedAll, combinedNonCode) ||
            covers(deletedCoverage, normalizePath(input.path))
          : inputCovers(input, combinedAll, combinedNonCode);
      if (!hit) {
        continue;
      }
      if (specPaths.has(input.path)) {
        hitSpec = true;
      } else {
        hitOther = true;
      }
    }
    if (!hitSpec && !hitOther) {
      skipped.push(gate);
      continue;
    }
    selected.push(
      gate.group === 'test' && hitSpec && !hitOther
        ? narrowTestGate(gate, affectedSpecs)
        : gate,
    );
  }
  return {
    selected,
    skipped,
    affectedSpecCount: affectedSpecs.size,
  };
};
