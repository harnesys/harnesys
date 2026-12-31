import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { computeWorkingTreeImpact, readWorkingTreeChanges } from '../impact/impact-diff-core.ts';
import { buildGateCatalog, groupSpecFiles } from './gate-catalog.ts';
import { narrowTestGate, selectAffectedGates } from './gate-affected.ts';
import { parseCliArgs } from './gate-cli.ts';
import {
  computeFingerprint,
  createFileHasher,
  createRepoIndex,
  gateSignature,
  resolveInputFiles,
} from './gate-files.ts';
import { runSelectedGates } from './gate-runner.ts';
import {
  GateUsageError,
  matchesSelector,
  resolveSelection,
} from './gate-select.ts';
import {
  buildPassedEntry,
  evaluateFreshness,
  loadGateState,
  saveGateState,
  updateGateStateEntry,
  type FingerprintContext,
} from './gate-state.ts';
import type { GateDefinition, GateStateFile } from './gate-types.ts';
import { renderLiveFrame, type LiveUiState } from './gate-ui.ts';

const tempRoots: string[] = [];

const makeTempRepo = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'harnesys-gates-'));
  tempRoots.push(root);
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
  return root;
};

afterAll(() => {
  for (const root of tempRoots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const makeGate = (overrides: Partial<GateDefinition> = {}): GateDefinition => ({
  id: 'test:sample',
  group: 'test',
  title: 'sample',
  command: ['true'],
  inputs: [{ path: 'src' }],
  ...overrides,
});

describe('cli argument parsing', () => {
  test('parses command, selectors and flags', () => {
    const options = parseCliArgs([
      'run',
      '--only',
      'lint,typecheck',
      '--only=test:server/*',
      '--skip',
      'lint:misc',
      '--force',
      '--no-cache',
      '--include-optional',
      '--include-heavy',
      '--affected',
      '--verbose',
      '--plain',
      '--keep-going',
      '--jobs',
      '2',
    ]);
    expect(options.command).toBe('run');
    expect(options.only).toEqual(['lint,typecheck', 'test:server/*']);
    expect(options.skip).toEqual(['lint:misc']);
    expect(options.force).toBe(true);
    expect(options.noCache).toBe(true);
    expect(options.includeOptional).toBe(true);
    expect(options.includeHeavy).toBe(true);
    expect(options.affected).toBe(true);
    expect(options.verbose).toBe(true);
    expect(options.plain).toBe(true);
    expect(options.keepGoing).toBe(true);
    expect(options.jobs).toBe(2);
  });

  test('defaults to run and validates values', () => {
    const defaults = parseCliArgs([]);
    expect(defaults.command).toBe('run');
    expect(defaults.affected).toBe(false);
    expect(defaults.jobs).toBeGreaterThan(0);
    expect(() => parseCliArgs(['nope'])).toThrow(GateUsageError);
    expect(() => parseCliArgs(['--only'])).toThrow(GateUsageError);
    expect(() => parseCliArgs(['--jobs', '0'])).toThrow(GateUsageError);
    expect(() => parseCliArgs(['--unknown'])).toThrow(GateUsageError);
  });

  test('parses plan, since and scope as affected selection', () => {
    const plan = parseCliArgs(['plan', '--since', 'origin/main', '--scope', 'apps/server']);
    expect(plan.command).toBe('plan');
    expect(plan.affected).toBe(true);
    expect(plan.since).toBe('origin/main');
    expect(plan.scopes).toEqual(['apps/server']);

    const dryRun = parseCliArgs(['--dry-run', '--scope=apps/webui']);
    expect(dryRun.command).toBe('plan');
    expect(dryRun.affected).toBe(true);
    expect(dryRun.scopes).toEqual(['apps/webui']);
  });
});

describe('gate selection', () => {
  const gates: GateDefinition[] = [
    makeGate({ id: 'lint-apps', group: 'lint' }),
    makeGate({ id: 'test:server/domain', group: 'test' }),
    makeGate({ id: 'test:e2e', group: 'e2e', optional: true }),
  ];

  test('matches exact id, group and glob', () => {
    expect(matchesSelector(gates[0]!, 'lint-apps')).toBe(true);
    expect(matchesSelector(gates[1]!, 'test')).toBe(true);
    expect(matchesSelector(gates[1]!, 'test:server/*')).toBe(true);
    expect(matchesSelector(gates[1]!, 'test:server')).toBe(false);
  });

  test('defaults to non-optional and supports only, skip and optional', () => {
    const base = resolveSelection(gates, { only: [], skip: [], includeOptional: false });
    expect(base.selected.map((gate) => gate.id)).toEqual(['lint-apps', 'test:server/domain']);

    const all = resolveSelection(gates, { only: [], skip: [], includeOptional: true });
    expect(all.selected.map((gate) => gate.id)).toEqual([
      'lint-apps',
      'test:server/domain',
      'test:e2e',
    ]);

    const only = resolveSelection(gates, {
      only: ['test*'],
      skip: ['test:e2e'],
      includeOptional: false,
    });
    expect(only.selected.map((gate) => gate.id)).toEqual(['test:server/domain']);
    expect(only.skippedBySelector.map((gate) => gate.id)).toEqual(['test:e2e']);

    const explicitOptional = resolveSelection(gates, {
      only: ['e2e'],
      skip: [],
      includeOptional: false,
    });
    expect(explicitOptional.selected.map((gate) => gate.id)).toEqual(['test:e2e']);

    expect(() =>
      resolveSelection(gates, { only: ['missing'], skip: [], includeOptional: false }),
    ).toThrow(GateUsageError);
    expect(() =>
      resolveSelection(gates, { only: [], skip: ['missing'], includeOptional: false }),
    ).toThrow(GateUsageError);
  });
});

describe('affected gate selection', () => {
  const loginSpec = 'apps/server/src/auth/login.spec.ts';
  const chatSpec = 'apps/server/src/chat/settings.spec.ts';
  const testGate = makeGate({
    id: 'test:server/application/_misc',
    group: 'test',
    title: 'bun test server/application/_misc (2 specs)',
    command: ['bun', 'test', loginSpec, chatSpec],
    inputs: [
      { path: loginSpec },
      { path: chatSpec },
      { path: 'apps/server', kind: 'non-code' },
    ],
    dependencyRoots: [loginSpec, chatSpec],
  });
  const gates: GateDefinition[] = [
    makeGate({
      id: 'lint:apps/server',
      group: 'lint',
      inputs: [{ path: 'apps/server' }, { path: 'package.json' }],
    }),
    makeGate({
      id: 'lint:apps/webui',
      group: 'lint',
      inputs: [{ path: 'apps/webui' }, { path: 'package.json' }],
    }),
    makeGate({
      id: 'typecheck:apps/server',
      group: 'typecheck',
      inputs: [{ path: 'apps/server' }],
    }),
    makeGate({
      id: 'typecheck:apps/webui',
      group: 'typecheck',
      inputs: [{ path: 'apps/webui' }],
    }),
    testGate,
    makeGate({ id: 'check:docs', group: 'check', inputs: [{ path: 'docs' }] }),
  ];

  test('selects only gates in the change radius and narrows test specs', () => {
    const result = selectAffectedGates(gates, {
      changedPaths: ['apps/server/src/auth/login.ts'],
      impactedPaths: ['apps/server/src/auth/login.ts', 'apps/webui/src/chat/chat.ts'],
      impactedSpecs: [loginSpec],
    });
    expect(result.selected.map((gate) => gate.id)).toEqual([
      'lint:apps/server',
      'typecheck:apps/server',
      'typecheck:apps/webui',
      'test:server/application/_misc',
    ]);
    expect(result.skipped.map((gate) => gate.id)).toEqual([
      'lint:apps/webui',
      'check:docs',
    ]);
    const test = result.selected.find((gate) => gate.id === 'test:server/application/_misc');
    expect(test?.command).toEqual(['bun', 'test', '--timeout=30000', loginSpec]);
    expect(test?.dependencyRoots).toEqual([loginSpec]);
    expect(test?.inputs.some((input) => input.path === chatSpec)).toBe(false);
    expect(test?.title).toContain('1/2 affected specs');
  });

  test('a directly changed spec runs alone and non-code changes keep the whole group', () => {
    const specOnly = selectAffectedGates(gates, {
      changedPaths: [chatSpec],
      impactedPaths: [],
      impactedSpecs: [],
    });
    expect(
      specOnly.selected.find((gate) => gate.id === 'test:server/application/_misc')?.command,
    ).toEqual(['bun', 'test', '--timeout=30000', chatSpec]);

    const nonCode = selectAffectedGates(gates, {
      changedPaths: ['apps/server/fixtures/chat.json'],
      impactedPaths: [],
      impactedSpecs: [],
    });
    const full = nonCode.selected.find((gate) => gate.id === 'test:server/application/_misc');
    expect(full?.command).toEqual(['bun', 'test', loginSpec, chatSpec]);
    expect(full?.dependencyRoots).toEqual([loginSpec, chatSpec]);
    expect(nonCode.selected.some((gate) => gate.id === 'lint:apps/webui')).toBe(false);

    const deleted = selectAffectedGates(gates, {
      changedPaths: ['apps/server/src/auth/login.ts'],
      deletedPaths: ['apps/server/src/auth/login.ts'],
      impactedPaths: [],
      impactedSpecs: [],
    });
    expect(deleted.selected.some((gate) => gate.id === 'test:server/application/_misc')).toBe(true);
  });

  test('narrowTestGate leaves full or unrelated groups unchanged', () => {
    expect(narrowTestGate(testGate, new Set([loginSpec, chatSpec]))).toBe(testGate);
    expect(narrowTestGate(testGate, new Set())).toBe(testGate);
  });

  test('impact rim computes specs reached from uncommitted symbol changes', () => {
    const root = makeTempRepo({
      'package.json': JSON.stringify({ name: 'root', private: true }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.' } }),
      'apps/server/src/auth/login.ts': "export function login() { return 'old'; }\n",
      'apps/server/src/auth/login.spec.ts':
        "import { login } from './login';\nexport const loginValue = login();\n",
      'apps/server/src/chat/settings.ts': "export function settings() { return 'x'; }\n",
      'apps/server/src/chat/settings.spec.ts':
        "import { settings } from './settings';\nexport const settingsValue = settings();\n",
    });
    const gitRun = (args: string[]) => {
      const result = Bun.spawnSync(['git', ...args], { cwd: root });
      if (result.exitCode !== 0) {
        throw new Error(result.stderr.toString());
      }
    };
    gitRun(['init', '-q']);
    gitRun(['config', 'user.email', 'test@example.com']);
    gitRun(['config', 'user.name', 'test']);
    gitRun(['add', '.']);
    gitRun(['commit', '-q', '-m', 'init']);
    writeFileSync(
      join(root, 'apps/server/src/auth/login.ts'),
      "export function login() { return 'new'; }\n",
    );
    const changes = readWorkingTreeChanges(root);
    const impact = computeWorkingTreeImpact({
      root,
      files: [
        'apps/server/src/auth/login.ts',
        'apps/server/src/auth/login.spec.ts',
        'apps/server/src/chat/settings.ts',
        'apps/server/src/chat/settings.spec.ts',
      ],
      changes,
    });
    expect(changes.paths).toEqual(['apps/server/src/auth/login.ts']);
    expect(impact.behaviorChanging).toBeGreaterThan(0);
    expect(impact.impactedSpecs).toContain('apps/server/src/auth/login.spec.ts');
    expect(impact.impactedSpecs).not.toContain('apps/server/src/chat/settings.spec.ts');
  });

  test('since reads committed branch changes and scope filters changed paths', () => {
    const root = makeTempRepo({
      'package.json': JSON.stringify({ name: 'root', private: true }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.' } }),
      'apps/server/src/auth/login.ts': "export function login() { return 'one'; }\n",
      'apps/server/src/auth/login.spec.ts':
        "import { login } from './login';\nexport const v = login();\n",
      'apps/webui/src/app.ts': 'export const app = 1;\n',
    });
    const gitRun = (args: string[]) => {
      const result = Bun.spawnSync(['git', ...args], { cwd: root });
      if (result.exitCode !== 0) {
        throw new Error(result.stderr.toString());
      }
    };
    gitRun(['init', '-q']);
    gitRun(['config', 'user.email', 'test@example.com']);
    gitRun(['config', 'user.name', 'test']);
    gitRun(['add', '.']);
    gitRun(['commit', '-q', '-m', 'init']);
    writeFileSync(
      join(root, 'apps/server/src/auth/login.ts'),
      "export function login() { return 'two'; }\n",
    );
    writeFileSync(join(root, 'apps/webui/src/app.ts'), 'export const app = 2;\n');
    gitRun(['add', '.']);
    gitRun(['commit', '-q', '-m', 'change']);

    const changes = readWorkingTreeChanges(root, { baseRef: 'HEAD~1' });
    expect(changes.paths).toEqual(['apps/server/src/auth/login.ts', 'apps/webui/src/app.ts']);
    const scoped = readWorkingTreeChanges(root, {
      baseRef: 'HEAD~1',
      scopes: ['apps/server'],
    });
    expect(scoped.paths).toEqual(['apps/server/src/auth/login.ts']);
    const impact = computeWorkingTreeImpact({
      root,
      files: [
        'apps/server/src/auth/login.ts',
        'apps/server/src/auth/login.spec.ts',
        'apps/webui/src/app.ts',
      ],
      changes: scoped,
    });
    expect(impact.impactedSpecs).toEqual(['apps/server/src/auth/login.spec.ts']);
  });
});

describe('test spec grouping', () => {
  test('keeps large areas separate and merges small ones per layer', () => {
    const serverLarge = Array.from(
      { length: 10 },
      (_, index) => `apps/server/src/app/infra/runtime/file-${index}.spec.ts`,
    );
    const files = [
      ...serverLarge,
      'apps/server/src/app/infra/small/a.spec.ts',
      'apps/server/src/app/infra/small/b.spec.ts',
      'apps/server/src/app/domain/issue/a.spec.ts',
      'apps/server/test/workflows/acceptance.spec.ts',
      'apps/webui/src/features/workflows/a.spec.ts',
      'apps/webui/src/features/workflows/b.spec.ts',
      'apps/webui/src/features/workflows/c.spec.ts',
      'apps/webui/src/features/workflows/d.spec.ts',
      'apps/webui/src/features/workflows/e.spec.ts',
      'apps/webui/src/features/workflows/f.spec.ts',
      'packages/harnesys/src/packs/issues/a.spec.ts',
      'packages/brix/src/a.spec.ts',
      ...Array.from(
        { length: 5 },
        (_, index) => `add-ons/harnesys.github/src/file-${index}.spec.ts`,
      ),
      'add-ons/harnesys.notion/src/a.spec.ts',
      'apps/cli/src/a.spec.ts',
      'scripts/gates/a.spec.ts',
    ];
    const groups = groupSpecFiles(files);
    const byKey = new Map(groups.map((group) => [group.key, group.files]));
    expect(byKey.get('server/infra/runtime')).toHaveLength(10);
    expect(byKey.get('server/infra/_misc')).toHaveLength(2);
    expect(byKey.get('server/domain/_misc')).toHaveLength(1);
    expect(byKey.get('server/test/_misc')).toHaveLength(1);
    expect(byKey.get('webui/features/workflows')).toHaveLength(6);
    expect(byKey.get('harnesys/packs/_misc')).toHaveLength(1);
    expect(byKey.get('packages/brix')).toHaveLength(1);
    expect(byKey.get('add-ons/harnesys.github')).toHaveLength(5);
    expect(byKey.get('add-ons/_misc')).toHaveLength(1);
    expect(byKey.get('apps/cli')).toHaveLength(1);
    expect(byKey.get('scripts')).toHaveLength(1);
    const flattened = groups.flatMap((group) => group.files);
    expect(flattened.sort()).toEqual([...files].sort());
    expect(new Set(flattened).size).toBe(files.length);
  });
});

describe('input resolution and fingerprints', () => {
  test('resolves exact files, directories, non-code filters and missing paths', () => {
    const root = makeTempRepo({
      'src/a.ts': 'a',
      'src/b.tsx': 'b',
      'src/config.json': '{}',
      'src/notes.md': '# notes',
      'docs/readme.md': 'docs',
      'node_modules/pkg/index.ts': 'ignored',
      '.cache/x.json': '{}',
    });
    const index = createRepoIndex(root);
    const resolved = resolveInputFiles(
      [
        { path: 'src' },
        { path: 'src', kind: 'non-code' },
        { path: 'docs/readme.md' },
        { path: 'nope.txt' },
      ],
      index,
    );
    expect(resolved.files).toEqual([
      'docs/readme.md',
      'src/a.ts',
      'src/b.tsx',
      'src/config.json',
      'src/notes.md',
    ]);
    expect(resolved.missing).toEqual(['nope.txt']);

    const nonCode = resolveInputFiles([{ path: 'src', kind: 'non-code' }], index);
    expect(nonCode.files).toEqual(['src/config.json', 'src/notes.md']);

    const missingExact = resolveInputFiles([{ path: '.hidden' }], index);
    expect(missingExact.files).toEqual([]);
    expect(missingExact.missing).toEqual(['.hidden']);
  });

  test('fingerprint is deterministic and sensitive to content and metadata', () => {
    const hashes = new Map([
      ['a.ts', 'hash-a'],
      ['b.ts', 'hash-b'],
    ]);
    const hashFile = (path: string) => hashes.get(path) ?? 'missing';
    const base = computeFingerprint({
      signature: 'sig',
      files: ['b.ts', 'a.ts'],
      missing: [],
      hashFile,
    });
    const reordered = computeFingerprint({
      signature: 'sig',
      files: ['a.ts', 'b.ts'],
      missing: [],
      hashFile,
    });
    expect(base).toBe(reordered);
    expect(
      computeFingerprint({ signature: 'sig2', files: ['a.ts', 'b.ts'], missing: [], hashFile }),
    ).not.toBe(base);
    expect(
      computeFingerprint({
        signature: 'sig',
        files: ['a.ts', 'b.ts'],
        missing: ['gone.ts'],
        hashFile,
      }),
    ).not.toBe(base);
    hashes.set('a.ts', 'hash-changed');
    expect(
      computeFingerprint({ signature: 'sig', files: ['a.ts', 'b.ts'], missing: [], hashFile }),
    ).not.toBe(base);
  });

  test('release version bumps do not change fingerprints, other edits still do', () => {
    const root = makeTempRepo({
      'apps/server/package.json': JSON.stringify({ name: 'server', version: '0.1.0', scripts: { a: 'x' } }),
      'apps/desktop/src-tauri/tauri.conf.json': JSON.stringify({ version: '0.1.0', productName: 'H' }),
      'apps/desktop/src-tauri/Cargo.toml': '[package]\nname = "desktop"\nversion = "0.1.0"\n',
    });
    const fingerprint = () =>
      computeFingerprint({
        signature: 'sig',
        files: [
          'apps/server/package.json',
          'apps/desktop/src-tauri/tauri.conf.json',
          'apps/desktop/src-tauri/Cargo.toml',
        ],
        missing: [],
        hashFile: createFileHasher(root).hash,
      });
    const before = fingerprint();
    writeFileSync(
      join(root, 'apps/server/package.json'),
      JSON.stringify({ name: 'server', version: '0.2.0', scripts: { a: 'x' } }),
    );
    writeFileSync(
      join(root, 'apps/desktop/src-tauri/tauri.conf.json'),
      JSON.stringify({ version: '0.2.0', productName: 'H' }),
    );
    writeFileSync(
      join(root, 'apps/desktop/src-tauri/Cargo.toml'),
      '[package]\nname = "desktop"\nversion = "0.2.0"\n',
    );
    expect(fingerprint()).toBe(before);
    writeFileSync(
      join(root, 'apps/server/package.json'),
      JSON.stringify({ name: 'server', version: '0.2.0', scripts: { a: 'changed' } }),
    );
    expect(fingerprint()).not.toBe(before);
  });

  test('gate signature changes with command, inputs and dependency roots', () => {
    const gate = makeGate();
    expect(gateSignature(gate)).toBe(gateSignature(makeGate()));
    expect(gateSignature(gate)).not.toBe(
      gateSignature(makeGate({ command: ['false'] })),
    );
    expect(gateSignature(gate)).not.toBe(
      gateSignature(makeGate({ dependencyRoots: ['src/a.spec.ts'] })),
    );
  });
});

describe('state freshness', () => {
  test('uses last pass until an input changes; failures always rerun', () => {
    const gate = makeGate({ inputs: [{ path: 'src/a.ts' }] });
    const hashes = new Map([['src/a.ts', 'one']]);
    const ctx: FingerprintContext = {
      resolve: () => ({ files: ['src/a.ts'], missing: [] }),
      hash: (path) => hashes.get(path) ?? 'none',
    };
    expect(evaluateFreshness(gate, undefined, ctx)).toMatchObject({
      fresh: false,
      reason: 'new',
    });

    const entry = buildPassedEntry(gate, ctx, undefined, 12);
    expect(evaluateFreshness(gate, entry, ctx)).toMatchObject({ fresh: true, reason: 'fresh' });

    hashes.set('src/a.ts', 'two');
    expect(evaluateFreshness(gate, entry, ctx)).toMatchObject({
      fresh: false,
      reason: 'inputs-changed',
    });

    expect(
      evaluateFreshness(gate, { ...entry, status: 'failed' }, ctx),
    ).toMatchObject({ fresh: false, reason: 'last-failed' });

    const testGate = makeGate({
      inputs: [{ path: 'src/a.spec.ts' }],
      dependencyRoots: ['src/a.spec.ts'],
    });
    expect(evaluateFreshness(testGate, entry, ctx)).toMatchObject({
      fresh: false,
      reason: 'inputs-changed',
    });
  });

  test('round-trips state through the cache file', () => {
    const root = makeTempRepo({});
    const state: GateStateFile = {
      version: 1,
      gates: {
        'lint:apps/server': {
          status: 'passed',
          fingerprint: 'abc',
          durationMs: 10,
          finishedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    };
    saveGateState(root, state);
    expect(loadGateState(root)).toEqual(state);
    expect(loadGateState(makeTempRepo({}))).toEqual({ version: 1, gates: {} });
  });

  test('concurrent state updates merge instead of clobbering each other', async () => {
    const root = makeTempRepo({});
    const entry = (fingerprint: string) => ({
      status: 'passed' as const,
      fingerprint,
      durationMs: 1,
      finishedAt: '2026-01-01T00:00:00.000Z',
    });
    await Promise.all([
      updateGateStateEntry(root, 'test:a', () => entry('a')),
      updateGateStateEntry(root, 'test:b', () => entry('b')),
    ]);
    const merged = loadGateState(root);
    expect(merged.gates['test:a']?.fingerprint).toBe('a');
    expect(merged.gates['test:b']?.fingerprint).toBe('b');
  });
});

describe('catalog discovery', () => {
  test('discovers workspaces, test groups and optional gates', () => {
    const root = makeTempRepo({
      'package.json': JSON.stringify({ name: 'root', private: true }),
      'bunfig.toml': '',
      'bun.lock': '',
      'tsconfig.json': '{}',
      'biome.json': '{}',
      'packages/lib/package.json': JSON.stringify({
        name: '@demo/lib',
        scripts: { typecheck: 'tsc --noEmit' },
      }),
      'packages/lib/src/index.ts': 'export const x = 1;',
      'apps/app/package.json': JSON.stringify({
        name: '@demo/app',
        scripts: { typecheck: 'tsc --noEmit' },
        dependencies: { '@demo/lib': 'workspace:*' },
      }),
      'apps/app/src/a.ts': 'export const a = 1;',
      'apps/app/src/a.spec.ts': 'test',
      'templates/external-addon/src/a.spec.ts': 'test',
      'packages/create-addon/template/src/a.spec.ts': 'test',
      'scripts/gates/a.spec.ts': 'test',
    });
    const index = createRepoIndex(root);
    const catalog = buildGateCatalog(index, root);
    const byId = new Map(catalog.gates.map((gate) => [gate.id, gate]));

    const appTypecheck = byId.get('typecheck:apps/app');
    expect(appTypecheck).toBeDefined();
    expect(appTypecheck?.inputs.map((input) => input.path)).toContain('packages/lib');
    expect(byId.has('typecheck:packages/lib')).toBe(true);

    const testGates = catalog.gates.filter((gate) => gate.group === 'test');
    const testPaths = testGates.flatMap((gate) => gate.dependencyRoots ?? []);
    expect(testPaths).toContain('apps/app/src/a.spec.ts');
    expect(testPaths).toContain('scripts/gates/a.spec.ts');
    expect(testPaths).not.toContain('templates/external-addon/src/a.spec.ts');
    expect(testPaths).not.toContain('packages/create-addon/template/src/a.spec.ts');

    expect(byId.get('test:e2e')?.optional).toBe(true);
    expect(byId.get('check:provider-names')?.optional).toBe(true);
    expect(catalog.gates.some((gate) => gate.id.startsWith('lint:'))).toBe(true);
  });

  test('docs and widget skill checks fingerprint every source they import', () => {
    const root = makeTempRepo({
      'package.json': JSON.stringify({ name: 'root', private: true }),
      'bunfig.toml': '',
      'bun.lock': '',
      'tsconfig.json': '{}',
      'biome.json': '{}',
    });
    const catalog = buildGateCatalog(createRepoIndex(root), root);
    const byId = new Map(catalog.gates.map((gate) => [gate.id, gate]));
    const pathsOf = (id: string) =>
      (byId.get(id)?.inputs ?? []).map((input) => input.path);

    expect(pathsOf('check:docs')).toContain('apps/server/assets/skills');
    expect(pathsOf('check:docs')).toContain('packages/harnesys');
    expect(pathsOf('check:docs')).toContain('packages/contracts/src');
    expect(pathsOf('check:skills')).toContain('apps/server/assets/skills/widget-creator');
    expect(pathsOf('check:skills')).toContain('packages/contracts/src');
    expect(pathsOf('check:skills')).toContain('packages/harnesys/src');
  });

  test('docs site check fingerprints files matched by ownership source globs', () => {
    const root = makeTempRepo({
      'package.json': JSON.stringify({ name: 'root', private: true }),
      'bunfig.toml': '',
      'bun.lock': '',
      'tsconfig.json': '{}',
      'biome.json': '{}',
      'apps/docs/ownership.json': JSON.stringify({
        version: 1,
        entries: [
          {
            id: 'install',
            docs: ['install/**'],
            sources: [
              'apps/desktop/src-tauri/Cargo.toml',
              'apps/cli/package.json',
              'packages/contracts/src/domains-*.ts',
            ],
          },
        ],
      }),
      'apps/desktop/src-tauri/Cargo.toml': '[package]\nversion = "1.0.0"\n',
      'apps/cli/package.json': '{}',
      'packages/contracts/src/domains-core.ts': 'export {};\n',
      'packages/contracts/src/unrelated.ts': 'export {};\n',
    });
    const catalog = buildGateCatalog(createRepoIndex(root), root);
    const paths = new Set(
      (catalog.gates.find((gate) => gate.id === 'check:docs-site')?.inputs ?? []).map(
        (input) => input.path,
      ),
    );
    expect(paths.has('apps/desktop/src-tauri/Cargo.toml')).toBe(true);
    expect(paths.has('apps/cli/package.json')).toBe(true);
    expect(paths.has('packages/contracts/src/domains-core.ts')).toBe(true);
    expect(paths.has('packages/contracts/src/unrelated.ts')).toBe(false);
  });
});

describe('live progress frame', () => {
  const now = 10_000;
  const state: LiveUiState = {
    gates: [
      { id: 'lint:a', group: 'lint', status: 'passed', durationMs: 1000, finishedAt: 1 },
      { id: 'lint:b', group: 'lint', status: 'fresh', durationMs: 500, finishedAt: 0 },
      { id: 'typecheck:a', group: 'typecheck', status: 'passed', durationMs: 2000, finishedAt: 2 },
      { id: 'typecheck:b', group: 'typecheck', status: 'running', startedAt: now - 3200 },
      { id: 'test:a', group: 'test', status: 'failed', durationMs: 4000, finishedAt: 3 },
      { id: 'test:b', group: 'test', status: 'pending' },
    ],
    skippedBySelector: 1,
    startedAt: now - 5000,
    now,
    frame: 0,
    width: 100,
    height: 30,
  };

  test('renders header, progress bar, counters and group checklist', () => {
    const lines = renderLiveFrame(state).map((line) => line.text);
    expect(lines[0]).toContain('4/6');
    expect(lines[0]).toContain('67%');
    expect(lines[0]).toContain('elapsed 00:05');
    expect(lines[0]).toContain('█');
    expect(lines[0]).toContain('░');
    expect(lines[1]).toContain('2 done');
    expect(lines[1]).toContain('1 running');
    expect(lines[1]).toContain('1 waiting');
    expect(lines[1]).toContain('1 failed');
    expect(lines[1]).toContain('1 fresh');
    expect(lines[1]).toContain('1 skipped');
    expect(lines.some((line) => line.includes('lint') && line.includes('done  2/2'))).toBe(true);
    expect(
      lines.some(
        (line) =>
          line.includes('typecheck') &&
          line.includes('done  1/2') &&
          line.includes('run  1') &&
          line.includes('left  0'),
      ),
    ).toBe(true);
    expect(
      lines.some(
        (line) =>
          line.includes('test') &&
          line.includes('done  1/2') &&
          line.includes('left  1') &&
          line.includes('fail  1'),
      ),
    ).toBe(true);
    expect(lines).toContain('Checklist');
    expect(lines.some((line) => line.includes('⠋ typecheck:b') && line.includes('3.2s'))).toBe(true);
    expect(lines.some((line) => line.startsWith('✗ test:a') && line.includes('4.0s'))).toBe(true);
    expect(lines.some((line) => line.startsWith('○ test:b') && line.includes('waiting'))).toBe(true);
  });

  test('compacts a long checklist into active, failed and recent gates', () => {
    const lines = renderLiveFrame({ ...state, height: 10 }).map((line) => line.text);
    expect(lines.length).toBeLessThanOrEqual(9);
    expect(lines.some((line) => line.includes('more; run "bun run gates list"'))).toBe(true);
    expect(lines.some((line) => line.includes('✗ test:a'))).toBe(true);
    expect(lines.some((line) => line.includes('typecheck:b'))).toBe(true);
    expect(lines.some((line) => line.includes('test:b'))).toBe(false);
  });

  test('shows 100% when everything is complete', () => {
    const lines = renderLiveFrame({
      ...state,
      gates: [
        { id: 'lint:a', group: 'lint', status: 'passed', durationMs: 100 },
        { id: 'lint:b', group: 'lint', status: 'fresh', durationMs: 100, finishedAt: 0 },
      ],
    }).map((line) => line.text);
    expect(lines[0]).toContain('2/2 100%');
  });
});

describe('runner caching integration', () => {
  test('skips a fresh pass, reruns after an input change, and reruns failures', async () => {
    const root = makeTempRepo({ 'src/input.txt': 'one' });
    const statePath = join(root, '.cache', 'gates', 'state.json');
    const state = { version: 1, gates: {} } as GateStateFile;
    const gate = makeGate({
      id: 'test:pass',
      command: ['bun', '-e', 'process.exit(0)'],
      inputs: [{ path: 'src/input.txt' }],
    });

    const first = await runSelectedGates({
      root,
      selected: [gate],
      skippedBySelector: 0,
      state,
      force: false,
      noCache: false,
      jobs: 1,
      verbose: false,
    });
    expect(first.passed).toEqual(['test:pass']);
    expect(first.failed).toEqual([]);
    expect(loadGateState(root).gates['test:pass']?.status).toBe('passed');
    expect(await Bun.file(statePath).exists()).toBe(true);

    const second = await runSelectedGates({
      root,
      selected: [gate],
      skippedBySelector: 0,
      state: loadGateState(root),
      force: false,
      noCache: false,
      jobs: 1,
      verbose: false,
    });
    expect(second.fresh).toEqual(['test:pass']);
    expect(second.passed).toEqual([]);

    writeFileSync(join(root, 'src/input.txt'), 'two');
    const third = await runSelectedGates({
      root,
      selected: [gate],
      skippedBySelector: 0,
      state: loadGateState(root),
      force: false,
      noCache: false,
      jobs: 1,
      verbose: false,
    });
    expect(third.passed).toEqual(['test:pass']);
    expect(third.fresh).toEqual([]);

    writeFileSync(join(root, 'src/other.txt'), 'one');
    const gateA = makeGate({
      id: 'test:a',
      command: ['bun', '-e', 'process.exit(0)'],
      inputs: [{ path: 'src/input.txt' }],
    });
    const gateB = makeGate({
      id: 'test:b',
      command: ['bun', '-e', 'process.exit(0)'],
      inputs: [{ path: 'src/other.txt' }],
    });
    const both = await runSelectedGates({
      root,
      selected: [gateA, gateB],
      skippedBySelector: 0,
      state: loadGateState(root),
      force: false,
      noCache: false,
      jobs: 1,
      verbose: false,
    });
    expect(both.passed).toEqual(['test:a', 'test:b']);
    writeFileSync(join(root, 'src/input.txt'), 'three');
    const scoped = await runSelectedGates({
      root,
      selected: [gateA, gateB],
      skippedBySelector: 0,
      state: loadGateState(root),
      force: false,
      noCache: false,
      jobs: 1,
      verbose: false,
    });
    expect(scoped.passed).toEqual(['test:a']);
    expect(scoped.fresh).toEqual(['test:b']);

    const failing = makeGate({
      id: 'test:fail',
      command: ['bun', '-e', 'process.exit(3)'],
      inputs: [{ path: 'src/input.txt' }],
    });
    const failed = await runSelectedGates({
      root,
      selected: [failing],
      skippedBySelector: 0,
      state: loadGateState(root),
      force: false,
      noCache: false,
      jobs: 1,
      verbose: false,
    });
    expect(failed.failed).toEqual(['test:fail']);
    expect(loadGateState(root).gates['test:fail']?.status).toBe('failed');
  });

  test('stops on first failure and interrupts other running gates', async () => {
    const root = makeTempRepo({});
    const state = { version: 1, gates: {} } as GateStateFile;
    const slow = makeGate({
      id: 'test:slow',
      command: ['bun', '-e', 'await Bun.sleep(8000)'],
      inputs: [],
    });
    const fastFail = makeGate({
      id: 'test:fast-fail',
      command: ['bun', '-e', 'process.exit(2)'],
      inputs: [],
    });
    const started = performance.now();
    const result = await runSelectedGates({
      root,
      selected: [slow, fastFail],
      skippedBySelector: 0,
      state,
      force: false,
      noCache: false,
      jobs: 2,
      verbose: false,
      plain: true,
    });
    expect(performance.now() - started).toBeLessThan(3000);
    expect(result.failed).toEqual(['test:fast-fail']);
    expect(result.passed).toEqual([]);
    expect(result.cancelled.length + result.notRun.length).toBe(1);
    expect(loadGateState(root).gates['test:slow']).toBeUndefined();
    expect(loadGateState(root).gates['test:fast-fail']?.status).toBe('failed');
  });

  test('keepGoing lets other gates finish after a failure', async () => {
    const root = makeTempRepo({});
    const state = { version: 1, gates: {} } as GateStateFile;
    const pass = makeGate({
      id: 'test:pass',
      command: ['bun', '-e', 'process.exit(0)'],
      inputs: [],
    });
    const fail = makeGate({
      id: 'test:fail',
      command: ['bun', '-e', 'process.exit(2)'],
      inputs: [],
    });
    const result = await runSelectedGates({
      root,
      selected: [pass, fail],
      skippedBySelector: 0,
      state,
      force: false,
      noCache: false,
      jobs: 2,
      verbose: false,
      plain: true,
      keepGoing: true,
    });
    expect(result.passed).toEqual(['test:pass']);
    expect(result.failed).toEqual(['test:fail']);
    expect(result.cancelled).toEqual([]);
    expect(result.notRun).toEqual([]);
  });
});
