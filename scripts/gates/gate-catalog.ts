import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RepoIndex } from './gate-files.ts';
import type { GateCatalog, GateDefinition, InputSpec } from './gate-types.ts';

const COMMON_INPUTS: readonly InputSpec[] = [
  { path: 'package.json' },
  { path: 'bun.lock' },
  { path: 'bunfig.toml' },
  { path: 'tsconfig.json' },
  { path: 'scripts/gates.ts' },
  { path: 'scripts/gates' },
  { path: 'scripts/impact' },
];

const DISCOVERED_TEST_IGNORE = ['templates/', 'packages/create-addon/template/'];

type Scope = 'server' | 'webui' | 'harnesys' | 'package' | 'addon' | 'cli' | 'scripts' | 'other';

interface RawSpecBucket {
  readonly scope: Scope;
  readonly layer: string;
  readonly primary: string;
  readonly files: string[];
}

export interface TestGroups {
  readonly key: string;
  readonly files: readonly string[];
}

export interface GroupThresholds {
  readonly server: number;
  readonly webui: number;
  readonly harnesys: number;
  readonly addon: number;
}

const DEFAULT_THRESHOLDS: GroupThresholds = {
  server: 10,
  webui: 6,
  harnesys: 10,
  addon: 5,
};

const SCOPE_ORDER: Record<Scope, number> = {
  server: 0,
  webui: 1,
  harnesys: 2,
  package: 3,
  addon: 4,
  cli: 5,
  scripts: 6,
  other: 7,
};

const segmentsOf = (path: string) => path.split('/');

const classifySpec = (file: string): { scope: Scope; layer: string; primary: string } => {
  if (file.startsWith('apps/server/src/app/')) {
    const rest = segmentsOf(file.slice('apps/server/src/app/'.length));
    const layer = rest[0] ?? '_root';
    const area = rest.length >= 3 ? rest[1] : undefined;
    if (layer === '_root' || layer === '') {
      return { scope: 'server', layer: '_root', primary: 'server/_root' };
    }
    return {
      scope: 'server',
      layer,
      primary: area === undefined ? `server/${layer}/_root` : `server/${layer}/${area}`,
    };
  }
  if (file.startsWith('apps/server/test/')) {
    const rest = segmentsOf(file.slice('apps/server/test/'.length));
    const area = rest.length >= 2 ? rest[0] : undefined;
    return {
      scope: 'server',
      layer: 'test',
      primary: area === undefined ? 'server/test/_root' : `server/test/${area}`,
    };
  }
  if (file.startsWith('apps/server/')) {
    return { scope: 'server', layer: '_other', primary: 'server/_other' };
  }
  if (file.startsWith('apps/webui/src/')) {
    const rest = segmentsOf(file.slice('apps/webui/src/'.length));
    const layer = rest[0] ?? '_root';
    const area = rest.length >= 3 ? rest[1] : undefined;
    if (layer === '_root' || layer === '') {
      return { scope: 'webui', layer: '_root', primary: 'webui/_root' };
    }
    return {
      scope: 'webui',
      layer,
      primary: area === undefined ? `webui/${layer}/_root` : `webui/${layer}/${area}`,
    };
  }
  if (file.startsWith('apps/webui/')) {
    return { scope: 'webui', layer: '_other', primary: 'webui/_other' };
  }
  if (file.startsWith('packages/harnesys/src/')) {
    const rest = segmentsOf(file.slice('packages/harnesys/src/'.length));
    const layer = rest[0] ?? '_root';
    const area = rest.length >= 3 ? rest[1] : undefined;
    if (layer === '_root' || layer === '') {
      return { scope: 'harnesys', layer: '_root', primary: 'harnesys/_root' };
    }
    return {
      scope: 'harnesys',
      layer,
      primary: area === undefined ? `harnesys/${layer}/_root` : `harnesys/${layer}/${area}`,
    };
  }
  if (file.startsWith('packages/')) {
    const pkg = segmentsOf(file)[1] ?? '_other';
    return { scope: 'package', layer: pkg, primary: `packages/${pkg}` };
  }
  if (file.startsWith('add-ons/')) {
    const addon = segmentsOf(file)[1] ?? '_other';
    return { scope: 'addon', layer: '_all', primary: `add-ons/${addon}` };
  }
  if (file.startsWith('apps/cli/')) {
    return { scope: 'cli', layer: '_all', primary: 'apps/cli' };
  }
  if (file.startsWith('scripts/')) {
    return { scope: 'scripts', layer: '_all', primary: 'scripts' };
  }
  const dir = segmentsOf(file).slice(0, -1).join('/');
  return { scope: 'other', layer: dir, primary: `other/${dir === '' ? '_root' : dir}` };
};

const mergeKeyFor = (scope: Scope, layer: string): string => {
  if (scope === 'addon') {
    return 'add-ons/_misc';
  }
  if (scope === 'server' || scope === 'webui' || scope === 'harnesys') {
    return `${scope}/${layer}/_misc`;
  }
  return `${scope}/_misc`;
};

const thresholdFor = (scope: Scope, thresholds: GroupThresholds): number | undefined => {
  if (scope === 'server') {
    return thresholds.server;
  }
  if (scope === 'webui') {
    return thresholds.webui;
  }
  if (scope === 'harnesys') {
    return thresholds.harnesys;
  }
  if (scope === 'addon') {
    return thresholds.addon;
  }
  return undefined;
};

export const groupSpecFiles = (
  files: readonly string[],
  thresholds: GroupThresholds = DEFAULT_THRESHOLDS,
): TestGroups[] => {
  const raw = new Map<string, RawSpecBucket>();
  for (const file of [...files].sort()) {
    const classified = classifySpec(file);
    const existing = raw.get(classified.primary);
    if (existing) {
      existing.files.push(file);
    } else {
      raw.set(classified.primary, { ...classified, files: [file] });
    }
  }

  const grouped = new Map<string, { scope: Scope; files: string[] }>();
  for (const [primary, bucket] of raw) {
    const threshold = thresholdFor(bucket.scope, thresholds);
    const key =
      threshold !== undefined && bucket.files.length < threshold
        ? mergeKeyFor(bucket.scope, bucket.layer)
        : primary;
    const existing = grouped.get(key);
    if (existing) {
      existing.files.push(...bucket.files);
    } else {
      grouped.set(key, { scope: bucket.scope, files: [...bucket.files] });
    }
  }

  return [...grouped.entries()]
    .map(([key, value]) => ({
      key,
      scope: value.scope,
      files: value.files.sort(),
    }))
    .sort(
      (left, right) =>
        SCOPE_ORDER[left.scope] - SCOPE_ORDER[right.scope] || left.key.localeCompare(right.key),
    )
    .map(({ key, files: groupFiles }) => ({ key, files: groupFiles }));
};

const isTestSpecFile = (path: string): boolean => {
  if (!/\.(spec|test)\.tsx?$/.test(path)) {
    return false;
  }
  return !DISCOVERED_TEST_IGNORE.some((prefix) => path.startsWith(prefix));
};

interface WorkspaceManifest {
  readonly dir: string;
  readonly name: string;
  readonly hasTypecheck: boolean;
  readonly dependencies: readonly string[];
}

const dependencyNamesOf = (manifest: Record<string, unknown>): string[] => {
  const names = new Set<string>();
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const value = manifest[field];
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    for (const key of Object.keys(value)) {
      names.add(key);
    }
  }
  return [...names];
};

const workspaceRank = (dir: string): number => {
  if (dir.startsWith('packages/')) {
    return 0;
  }
  if (dir.startsWith('apps/')) {
    return 1;
  }
  if (dir.startsWith('add-ons/')) {
    return 2;
  }
  return 3;
};

const loadWorkspaces = (index: RepoIndex, root: string): WorkspaceManifest[] => {
  const workspaces: WorkspaceManifest[] = [];
  for (const path of index.files) {
    if (!/^(packages|apps|add-ons)\/[^/]+\/package\.json$/.test(path)) {
      continue;
    }
    const dir = path.slice(0, -'/package.json'.length);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(root, path), 'utf8'));
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      continue;
    }
    const record = parsed as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name : dir;
    const scripts = record.scripts;
    const hasTypecheck =
      typeof scripts === 'object' &&
      scripts !== null &&
      typeof (scripts as Record<string, unknown>).typecheck === 'string';
    workspaces.push({
      dir,
      name,
      hasTypecheck,
      dependencies: dependencyNamesOf(record),
    });
  }
  return workspaces.sort(
    (left, right) => workspaceRank(left.dir) - workspaceRank(right.dir) || left.dir.localeCompare(right.dir),
  );
};

const workspaceDependencyClosure = (
  workspace: WorkspaceManifest,
  workspaces: readonly WorkspaceManifest[],
): string[] => {
  const byName = new Map(workspaces.map((entry) => [entry.name, entry]));
  const visited = new Set<string>();
  const queue = [...workspace.dependencies];
  while (queue.length > 0) {
    const name = queue.pop();
    if (name === undefined) {
      continue;
    }
    const dependency = byName.get(name);
    if (!dependency || visited.has(dependency.dir) || dependency.dir === workspace.dir) {
      continue;
    }
    visited.add(dependency.dir);
    for (const nested of dependency.dependencies) {
      if (!visited.has(nested)) {
        queue.push(nested);
      }
    }
  }
  return [...visited].sort();
};

const withCommonInputs = (specs: readonly InputSpec[]): InputSpec[] => [
  ...specs,
  ...COMMON_INPUTS,
];

const createLintGates = (index: RepoIndex): GateDefinition[] => {
  const biomeInputs: InputSpec[] = [
    { path: 'biome.json' },
    { path: 'lint' },
    { path: '.gitignore' },
  ];
  const rootJsonAndTs = index.files.filter(
    (file) => !file.includes('/') && /\.(ts|json)$/.test(file) && file !== 'bun.lock',
  );
  const miscPaths = ['apps/cli', 'apps/desktop', 'templates', ...rootJsonAndTs];
  const specs: Array<{ id: string; title: string; paths: readonly string[] }> = [
    { id: 'lint:apps/server', title: 'biome: apps/server', paths: ['apps/server'] },
    { id: 'lint:apps/webui', title: 'biome: apps/webui', paths: ['apps/webui'] },
    { id: 'lint:packages', title: 'biome: packages', paths: ['packages'] },
    { id: 'lint:add-ons', title: 'biome: add-ons', paths: ['add-ons'] },
    { id: 'lint:misc', title: 'biome: cli, desktop, templates, root configs', paths: miscPaths },
  ];
  return specs.map((spec) => ({
    id: spec.id,
    group: 'lint',
    title: spec.title,
    command: ['bunx', 'biome', 'check', ...spec.paths],
    inputs: withCommonInputs([
      ...biomeInputs,
      ...spec.paths.map((path) => ({ path })),
    ]),
  }));
};

const createTypecheckGates = (
  workspaces: readonly WorkspaceManifest[],
): GateDefinition[] =>
  workspaces
    .filter((workspace) => workspace.hasTypecheck)
    .map((workspace) => {
      const dependencyDirs = workspaceDependencyClosure(workspace, workspaces);
      return {
        id: `typecheck:${workspace.dir}`,
        group: 'typecheck',
        title: `typecheck ${workspace.name}`,
        command: ['bun', 'run', '--cwd', workspace.dir, 'typecheck'],
        inputs: withCommonInputs([
          { path: workspace.dir },
          ...dependencyDirs.map((dir) => ({ path: dir })),
        ]),
      };
    });

const GLOB_PATTERN = /[*?[\]{}]/;

interface DocsOwnership {
  readonly entries?: readonly { readonly sources?: readonly string[] }[];
}

/**
 * The docs freshness gate must fingerprint every source file the checker scans.
 * Ownership source patterns are the source of truth, so expand them into the
 * catalog instead of maintaining a second hand-written input list that drifts.
 */
const docsOwnershipInputs = (index: RepoIndex, root: string): InputSpec[] => {
  const ownershipPath = join(root, 'apps/docs/ownership.json');
  if (!existsSync(ownershipPath)) {
    return [];
  }
  const ownership = JSON.parse(readFileSync(ownershipPath, 'utf8')) as DocsOwnership;
  const inputs = new Set<string>();
  for (const entry of ownership.entries ?? []) {
    for (const source of entry.sources ?? []) {
      if (!GLOB_PATTERN.test(source)) {
        inputs.add(source);
        continue;
      }
      const glob = new Bun.Glob(source);
      for (const file of index.files) {
        if (glob.match(file)) {
          inputs.add(file);
        }
      }
    }
  }
  return [...inputs].sort().map((path) => ({ path }));
};

const createCheckGates = (index: RepoIndex, root: string): GateDefinition[] => [
  {
    id: 'check:persistence-perf',
    group: 'check',
    title: 'persistence connection ownership',
    command: ['bun', 'run', 'check:persistence-perf'],
    inputs: withCommonInputs([
      { path: 'scripts/check-persistence-perf.ts' },
      { path: 'apps/server/src' },
    ]),
  },
  {
    id: 'check:compiler',
    group: 'check',
    title: 'React Compiler health',
    command: ['bun', 'run', 'check:compiler'],
    inputs: withCommonInputs([
      { path: 'scripts/compiler-health.ts' },
      { path: 'apps/webui/src' },
      { path: 'apps/webui/package.json' },
    ]),
  },
  {
    id: 'check:build',
    group: 'check',
    title: 'compile host/web/cli, smoke compiled host, and build sdk + webui client',
    command: ['bun', 'run', 'check:build'],
    inputs: withCommonInputs([
      { path: 'scripts/check-build.ts' },
      { path: 'scripts/check-compiled-host.ts' },
      { path: 'scripts/ripgrep.ts' },
      { path: 'apps/server' },
      { path: 'apps/webui' },
      { path: 'apps/cli' },
      { path: 'packages' },
      { path: 'add-ons' },
    ]),
  },
  {
    id: 'check:docs',
    group: 'check',
    title: 'tool and skill docs in sync',
    command: ['bun', 'run', 'docs:check'],
    inputs: withCommonInputs([
      { path: 'scripts/check-skill-docs.ts' },
      { path: 'apps/server/assets/skills' },
      { path: 'packages/harnesys' },
      { path: 'packages/contracts/src' },
    ]),
  },
  {
    id: 'check:docs-site',
    group: 'check',
    title: 'user docs ownership, changed-area review, links, and frontmatter',
    command: ['bun', 'run', 'docs:site'],
    inputs: withCommonInputs([
      { path: 'scripts/check-doc-freshness.ts' },
      { path: 'apps/docs/content' },
      { path: 'apps/docs/ownership.json' },
      { path: 'apps/docs/build.tsx' },
      { path: 'apps/server/src' },
      { path: 'apps/webui/src' },
      { path: 'apps/cli/src' },
      { path: 'apps/desktop/src-tauri/src' },
      { path: 'apps/desktop/src-tauri/tauri.conf.json' },
      { path: 'packages' },
      { path: 'add-ons' },
      { path: 'deploy' },
      { path: 'templates' },
      { path: '.env.example' },
      { path: 'LICENSE' },
      { path: 'CLA.md' },
      { path: 'scripts/install.sh' },
      { path: 'scripts/release.ts' },
      ...docsOwnershipInputs(index, root),
    ]),
  },
  {
    id: 'check:docs-build',
    group: 'check',
    title: 'user docs static build',
    command: ['bun', 'run', '--cwd', 'apps/docs', 'build'],
    inputs: withCommonInputs([
      { path: 'apps/docs/content' },
      { path: 'apps/docs/build.tsx' },
      { path: 'apps/docs/src' },
      { path: 'apps/docs/package.json' },
      { path: 'apps/webui/src/styles/markdown.css' },
      { path: 'apps/webui/src/styles/syntax.css' },
      { path: 'apps/webui/src/styles/theme.css' },
    ]),
  },
  {
    id: 'check:skills',
    group: 'check',
    title: 'generated widget skill references',
    command: ['bun', 'run', 'skills:check'],
    inputs: withCommonInputs([
      { path: 'scripts/gen-widget-skill-refs.ts' },
      { path: 'packages/contracts/src' },
      { path: 'packages/harnesys/src' },
      { path: 'apps/server/assets/skills/widget-creator' },
    ]),
  },
];

const workspaceRootsForFiles = (
  files: readonly string[],
  workspaceDirs: readonly string[],
): string[] => {
  const roots = new Set<string>();
  for (const dir of [...workspaceDirs].sort((left, right) => right.length - left.length)) {
    if (files.some((file) => file.startsWith(`${dir}/`))) {
      roots.add(dir);
    }
  }
  return [...roots].sort();
};

const createTestGates = (
  index: RepoIndex,
  workspaceDirs: readonly string[],
): GateDefinition[] => {
  const specFiles = index.files.filter(isTestSpecFile);
  return groupSpecFiles(specFiles).map((group) => {
    const roots = workspaceRootsForFiles(group.files, workspaceDirs);
    const inputs: InputSpec[] = [
      ...group.files.map((path) => ({ path })),
      ...roots.map((path) => ({ path, kind: 'non-code' as const })),
    ];
    return {
      id: `test:${group.key}`,
      group: 'test',
      title: `bun test ${group.key} (${group.files.length} specs)`,
      command: ['bun', 'test', '--timeout=30000', ...group.files],
      inputs: withCommonInputs(inputs),
      dependencyRoots: group.files,
    };
  });
};

const createOptionalGates = (): GateDefinition[] => [
  {
    id: 'check:provider-names',
    group: 'extra',
    title: 'provider tokens outside infra/apps/providers',
    command: ['bun', 'run', 'check:provider-names'],
    optional: true,
    inputs: withCommonInputs([
      { path: 'scripts/check-provider-names.ts' },
      { path: 'apps/server/src' },
      { path: 'apps/webui/src' },
    ]),
  },
  {
    id: 'test:e2e',
    group: 'e2e',
    title: 'Playwright e2e suite',
    command: ['bun', 'run', 'test:e2e'],
    optional: true,
    inputs: withCommonInputs([
      { path: 'apps/server' },
      { path: 'apps/webui' },
      { path: 'apps/cli' },
      { path: 'packages' },
      { path: 'add-ons' },
    ]),
  },
];

export const buildGateCatalog = (index: RepoIndex, root: string): GateCatalog => {
  const workspaces = loadWorkspaces(index, root);
  const workspaceDirs = [...workspaces.map((workspace) => workspace.dir), 'scripts'].sort();
  const gates: GateDefinition[] = [
    ...createLintGates(index),
    ...createTypecheckGates(workspaces),
    ...createCheckGates(index, root),
    ...createTestGates(index, workspaceDirs),
    ...createOptionalGates(),
  ];
  return { gates, workspaceDirs };
};
