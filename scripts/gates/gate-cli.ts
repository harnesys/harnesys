import { cpus } from 'node:os';
import {
  computeWorkingTreeImpact,
  readWorkingTreeChanges,
  type WorkingTreeChanges,
} from '../impact/impact-diff-core.ts';
import { repoRoot } from '../impact/impact-workspace.ts';
import { selectAffectedGates } from './gate-affected.ts';
import { buildGateCatalog } from './gate-catalog.ts';
import {
  createFileHasher,
  createRepoIndex,
  resolveInputFiles,
} from './gate-files.ts';
import { runSelectedGates } from './gate-runner.ts';
import {
  GateUsageError,
  matchesSelector,
  resolveSelection,
  splitSelectors,
} from './gate-select.ts';
import {
  clearGateState,
  evaluateFreshness,
  loadGateState,
  saveGateState,
  type FingerprintContext,
} from './gate-state.ts';
import type { GateDefinition, GateStateFile } from './gate-types.ts';

type Command = 'run' | 'plan' | 'status' | 'list' | 'reset' | 'help';

interface CliOptions {
  readonly command: Command;
  readonly only: string[];
  readonly skip: string[];
  readonly force: boolean;
  readonly noCache: boolean;
  readonly includeOptional: boolean;
  readonly includeHeavy: boolean;
  readonly affected: boolean;
  readonly since: string | undefined;
  readonly scopes: string[];
  readonly verbose: boolean;
  readonly plain: boolean;
  readonly keepGoing: boolean;
  readonly jobs: number;
}

const HELP = `usage:
  bun run gates [options]          run gates; reuse fresh passed results
  bun run gates plan [options]     show which gates would run, without running them
  bun run gates status [options]   show fresh / stale / failed / never per gate
  bun run gates list               list gate ids, groups and commands
  bun run gates reset [--only ...] clear cached results (all or selected gates)

scope-aware selection (use this while working; full gates are for before push):
  --affected, --impact  only gates reachable from uncommitted changes via impact radius
  --since <ref>         changes since branch/commit ref plus working tree (implies --affected)
  --scope <path>        limit changed paths to a repo-relative prefix (implies --affected), repeatable
  --only <selectors>    run only matching gates (id, group, or glob), repeatable/comma-separated
  --skip <selectors>    skip matching gates for this run, repeatable/comma-separated
  --include-optional    also select optional gates (e2e, extra checkers)
  --include-heavy       with --affected, also run heavy gates (build/e2e); skipped by default
  --plan, --dry-run     alias for the plan command

execution:
  --force, --all        rerun selected gates even when cached as fresh
  --no-cache, --fresh   neither read nor write cached results (runs all selected)
  --jobs <n>, -j <n>    parallel gate processes (default ${Math.max(1, Math.min(4, cpus().length))})
  --verbose, -v         show output of passing gates too
  --plain, --no-tui     disable the live progress checklist (line output only)
  --keep-going          continue other gates after a failure (default: stop on first failure)
  --fail-fast           stop on first failure (default; accepted for clarity)
  -h, --help            show this help

examples:
  bun run gates --affected
  bun run gates --since origin/main --plan
  bun run gates --scope apps/server/src/features/foo
  bun run gates --only typecheck:apps/server,test:server/application/issues
  bun run gates --skip lint:apps/webui
  bun run gates status
  bun run gates reset

behavior:
  A passed gate is skipped only while the content fingerprint of its inputs is
  unchanged. Failed gates always rerun. Test gates fingerprint their static
  import closure, so a fix in an unrelated area does not invalidate them.
  On the first failure gates stop immediately, running gates are interrupted,
  and the failing gate's error output plus the exact rerun command are shown.
  With --affected, git diff HEAD + untracked files drive scripts/impact:
  only gates whose inputs or impacted specs are in the change radius run,
  test groups are narrowed to the affected spec files (their cached
  fingerprint is narrowed too, so a later full run still executes all specs),
  and heavy build/e2e gates are skipped unless explicitly selected.
  Concurrent gate processes share a global slot limit (default min(4, cpus);
  override with HARNESYS_GATE_SLOTS), reuse a fresh pass for the same gate,
  and merge state updates under a lock. Heavy gates run last and exclusively.
  State is stored in .cache/gates/state.json (gitignored).`;

const defaultJobs = (): number => Math.max(1, Math.min(4, cpus().length));

export const parseCliArgs = (argv: readonly string[]): CliOptions => {
  let command: Command | undefined;
  const only: string[] = [];
  const skip: string[] = [];
  let force = false;
  let noCache = false;
  let includeOptional = false;
  let includeHeavy = false;
  let affected = false;
  let since: string | undefined;
  const scopes: string[] = [];
  let verbose = false;
  let plain = false;
  let keepGoing = false;
  let jobs: number | undefined;

  const readValue = (index: number, option: string, inline: string | undefined): { value: string; next: number } => {
    if (inline !== undefined) {
      return { value: inline, next: index };
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('-')) {
      throw new GateUsageError(`option ${option} needs a value`);
    }
    return { value, next: index + 1 };
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined || arg === '--') {
      continue;
    }
    if (!arg.startsWith('-')) {
      if (command === undefined) {
        if (
          arg === 'run' ||
          arg === 'plan' ||
          arg === 'status' ||
          arg === 'list' ||
          arg === 'reset' ||
          arg === 'help'
        ) {
          command = arg;
          continue;
        }
        throw new GateUsageError(
          `unknown command "${arg}" (expected run, plan, status, list, reset or help)`,
        );
      }
      throw new GateUsageError(`unexpected argument "${arg}"`);
    }
    if (arg === '-h' || arg === '--help') {
      command = 'help';
      continue;
    }
    if (arg === '--force' || arg === '--all') {
      force = true;
      continue;
    }
    if (arg === '--no-cache' || arg === '--fresh') {
      noCache = true;
      continue;
    }
    if (arg === '--include-optional') {
      includeOptional = true;
      continue;
    }
    if (arg === '--include-heavy') {
      includeHeavy = true;
      continue;
    }
    if (arg === '--affected' || arg === '--impact') {
      affected = true;
      continue;
    }
    if (arg === '--plan' || arg === '--dry-run') {
      command = 'plan';
      continue;
    }
    if (arg.startsWith('--since=')) {
      since = arg.slice('--since='.length);
      affected = true;
      continue;
    }
    if (arg === '--since' || arg === '--base') {
      const parsed = readValue(index, arg, undefined);
      since = parsed.value;
      affected = true;
      index = parsed.next;
      continue;
    }
    if (arg.startsWith('--scope=')) {
      scopes.push(arg.slice('--scope='.length));
      affected = true;
      continue;
    }
    if (arg === '--scope') {
      const parsed = readValue(index, '--scope', undefined);
      scopes.push(parsed.value);
      affected = true;
      index = parsed.next;
      continue;
    }
    if (arg === '--verbose' || arg === '-v') {
      verbose = true;
      continue;
    }
    if (arg === '--plain' || arg === '--no-tui') {
      plain = true;
      continue;
    }
    if (arg === '--keep-going') {
      keepGoing = true;
      continue;
    }
    if (arg === '--fail-fast') {
      keepGoing = false;
      continue;
    }
    if (arg.startsWith('--only=')) {
      only.push(arg.slice('--only='.length));
      continue;
    }
    if (arg === '--only') {
      const parsed = readValue(index, '--only', undefined);
      only.push(parsed.value);
      index = parsed.next;
      continue;
    }
    if (arg.startsWith('--skip=')) {
      skip.push(arg.slice('--skip='.length));
      continue;
    }
    if (arg === '--skip') {
      const parsed = readValue(index, '--skip', undefined);
      skip.push(parsed.value);
      index = parsed.next;
      continue;
    }
    if (arg.startsWith('--jobs=') || arg === '--jobs' || arg === '-j') {
      const inline = arg.startsWith('--jobs=') ? arg.slice('--jobs='.length) : undefined;
      const parsed = readValue(index, arg === '-j' ? '-j' : '--jobs', inline);
      const value = Number.parseInt(parsed.value, 10);
      if (!Number.isInteger(value) || value < 1 || value > 64) {
        throw new GateUsageError(`invalid job count "${parsed.value}" (expected integer 1..64)`);
      }
      jobs = value;
      index = parsed.next;
      continue;
    }
    throw new GateUsageError(`unknown option "${arg}" (run "bun run gates --help")`);
  }

  return {
    command: command ?? 'run',
    only,
    skip,
    force,
    noCache,
    includeOptional,
    includeHeavy,
    affected,
    since,
    scopes,
    verbose,
    plain,
    keepGoing,
    jobs: jobs ?? defaultJobs(),
  };
};

const formatDuration = (ms: number): string => {
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  const totalSeconds = Math.round(ms / 1000);
  return `${Math.floor(totalSeconds / 60)}m ${String(totalSeconds % 60).padStart(2, '0')}s`;
};

const formatAge = (finishedAt: string): string => {
  const timestamp = Date.parse(finishedAt);
  if (Number.isNaN(timestamp)) {
    return 'unknown';
  }
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 10) {
    return 'just now';
  }
  if (seconds < 60) {
    return `${seconds}s ago`;
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m ago`;
  }
  if (seconds < 86_400) {
    return `${Math.floor(seconds / 3600)}h ago`;
  }
  return `${Math.floor(seconds / 86_400)}d ago`;
};

const writeLine = (text: string) => {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
};

const printCatalogList = (gates: readonly GateDefinition[]): void => {
  const groups = new Map<string, GateDefinition[]>();
  for (const gate of gates) {
    const existing = groups.get(gate.group);
    if (existing) {
      existing.push(gate);
    } else {
      groups.set(gate.group, [gate]);
    }
  }
  const idWidth = Math.max(12, ...gates.map((gate) => gate.id.length));
  for (const [group, entries] of groups) {
    writeLine(group);
    for (const gate of entries) {
      const suffix = gate.optional ? '  [optional]' : '';
      const command = gate.command.join(' ');
      const display = command.length > 100 ? `${command.slice(0, 97)}...` : command;
      writeLine(`  ${gate.id.padEnd(idWidth)}  ${display}${suffix}`);
    }
  }
};

const printStatus = (
  gates: readonly GateDefinition[],
  state: GateStateFile,
  ctx: FingerprintContext,
): void => {
  const idWidth = Math.max(12, ...gates.map((gate) => gate.id.length));
  const count = { fresh: 0, stale: 0, failed: 0, never: 0 };
  for (const gate of gates) {
    const entry = state.gates[gate.id];
    if (!entry) {
      count.never += 1;
      writeLine(`NEVER  ${gate.id.padEnd(idWidth)}  not run yet`);
      continue;
    }
    if (entry.status !== 'passed') {
      count.failed += 1;
      writeLine(
        `FAILED ${gate.id.padEnd(idWidth)}  last failed ${formatAge(entry.finishedAt)} (${formatDuration(entry.durationMs)})`,
      );
      continue;
    }
    const freshness = evaluateFreshness(gate, entry, ctx);
    if (freshness.fresh) {
      count.fresh += 1;
      writeLine(
        `FRESH  ${gate.id.padEnd(idWidth)}  passed ${formatAge(entry.finishedAt)} (${formatDuration(entry.durationMs)})`,
      );
    } else {
      count.stale += 1;
      writeLine(
        `STALE  ${gate.id.padEnd(idWidth)}  passed ${formatAge(entry.finishedAt)}; inputs changed`,
      );
    }
  }
  writeLine(
    `\nstatus: ${count.fresh} fresh, ${count.stale} stale, ${count.failed} failed, ${count.never} never`,
  );
};

export interface CliContext {
  readonly root: string;
}

export const runCli = async (
  argv: readonly string[],
  context?: Partial<CliContext>,
): Promise<number> => {
  try {
    const options = parseCliArgs(argv);
    if (options.command === 'help') {
      writeLine(HELP);
      return 0;
    }
    if (options.affected && options.command !== 'run' && options.command !== 'plan') {
      throw new GateUsageError('--affected/--since/--scope are only valid when running or planning gates');
    }

    const root = context?.root ?? repoRoot;
    const index = createRepoIndex(root);
    const catalog = buildGateCatalog(index, root);

    if (options.command === 'list') {
      const selection = {
        only: splitSelectors(options.only),
        skip: splitSelectors(options.skip),
        includeOptional: true,
      };
      const selected =
        selection.only.length > 0 || selection.skip.length > 0
          ? resolveSelection(catalog.gates, selection).selected
          : catalog.gates;
      printCatalogList(selected);
      return 0;
    }

    if (options.command === 'reset') {
      const only = splitSelectors(options.only);
      if (only.length === 0) {
        clearGateState(root);
        writeLine('gates: cleared cached results');
        return 0;
      }
      for (const selector of only) {
        if (!catalog.gates.some((gate) => matchesSelector(gate, selector))) {
          throw new GateUsageError(`--only selector "${selector}" matched no gates`);
        }
      }
      const state = loadGateState(root);
      const next: Record<string, GateStateFile['gates'][string]> = {};
      let removed = 0;
      for (const [id, entry] of Object.entries(state.gates)) {
        const gate = catalog.gates.find((candidate) => candidate.id === id);
        const matches =
          gate !== undefined ? only.some((selector) => matchesSelector(gate, selector)) : false;
        if (matches) {
          removed += 1;
        } else {
          next[id] = entry;
        }
      }
      saveGateState(root, { version: state.version, gates: next });
      writeLine(`gates: cleared ${removed} cached result(s)`);
      return 0;
    }

    if (options.command === 'status') {
      const selection = resolveSelection(catalog.gates, {
        only: options.only,
        skip: options.skip,
        includeOptional: options.includeOptional,
      });
      const hasher = createFileHasher(root);
      const ctx: FingerprintContext = {
        resolve: (gate) => resolveInputFiles(gate.inputs, index),
        hash: (path) => hasher.hash(path),
      };
      printStatus(selection.selected, loadGateState(root), ctx);
      return 0;
    }

    const selection = resolveSelection(catalog.gates, {
      only: options.only,
      skip: options.skip,
      includeOptional: options.includeOptional,
    });
    if (selection.selected.length === 0) {
      writeLine('gates: no gates selected');
      return 0;
    }
    let selected = selection.selected;
    let skippedByAffected = 0;
    if (options.affected) {
      let changes: WorkingTreeChanges;
      try {
        changes = readWorkingTreeChanges(root, {
          baseRef: options.since,
          scopes: options.scopes,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new GateUsageError(`--affected needs a git repository: ${message}`);
      }
      const scopeNote =
        options.scopes.length > 0 ? ` in scope ${options.scopes.join(', ')}` : '';
      const sinceNote = options.since !== undefined ? ` since ${options.since}` : '';
      if (changes.paths.length === 0) {
        writeLine(`gates: --affected${sinceNote}${scopeNote}: no changes; no gates selected`);
        return 0;
      }
      const impact = computeWorkingTreeImpact({
        root,
        files: index.files,
        changes,
        options: { baseRef: options.since, scopes: options.scopes },
      });
      const affected = selectAffectedGates(selection.selected, {
        changedPaths: changes.paths,
        impactedPaths: impact.impactedPaths,
        impactedSpecs: impact.impactedSpecs,
        deletedPaths: impact.deletedPaths,
      });
      const explicitSelection = splitSelectors(options.only).length > 0;
      const heavySkipped =
        !options.includeHeavy && !explicitSelection
          ? affected.selected.filter((gate) => gate.heavy === true)
          : [];
      const heavySkippedIds = new Set(heavySkipped.map((gate) => gate.id));
      const scoped = affected.selected.filter((gate) => !heavySkippedIds.has(gate.id));
      selected = scoped;
      skippedByAffected = affected.skipped.length + heavySkipped.length;
      writeLine(
        `gates: --affected${sinceNote}${scopeNote}: ${changes.paths.length} changed file(s), ` +
          `${impact.impactedSpecs.length} impacted spec(s), ` +
          `${selected.length}/${selection.selected.length} gate(s) selected` +
          (skippedByAffected > 0 ? `, ${skippedByAffected} skipped` : ''),
      );
      if (heavySkipped.length > 0) {
        writeLine(
          `gates: heavy gate(s) skipped by --affected: ${heavySkipped.map((gate) => gate.id).join(', ')} ` +
            '(use --include-heavy or --only to run them)',
        );
      }
    }
    if (selected.length === 0) {
      writeLine('gates: no gates affected by the current changes');
      return 0;
    }
    if (options.command === 'plan') {
      const state = options.noCache ? undefined : loadGateState(root);
      const hasher = createFileHasher(root);
      const ctx: FingerprintContext = {
        resolve: (gate) => resolveInputFiles(gate.inputs, index),
        hash: (path) => hasher.hash(path),
      };
      const fresh: GateDefinition[] = [];
      const run: GateDefinition[] = [];
      for (const gate of selected) {
        const isFresh =
          state !== undefined &&
          !options.force &&
          evaluateFreshness(gate, state.gates[gate.id], ctx).fresh;
        (isFresh ? fresh : run).push(gate);
      }
      writeLine(
        `gates plan: ${selected.length} selected, ${run.length} would run, ${fresh.length} fresh`,
      );
      for (const gate of run) {
        const marker = gate.heavy ? 'RUN[heavy]' : 'RUN';
        writeLine(`  ${marker.padEnd(10)} ${gate.id}  ${gate.title}`);
      }
      for (const gate of fresh) {
        writeLine(`  ${'FRESH'.padEnd(10)} ${gate.id}`);
      }
      return 0;
    }
    const state = options.noCache ? undefined : loadGateState(root);
    const result = await runSelectedGates({
      root,
      selected,
      skippedBySelector: selection.skippedBySelector.length,
      skippedByAffected,
      state,
      force: options.force,
      noCache: options.noCache,
      jobs: options.jobs,
      verbose: options.verbose,
      plain: options.plain,
      keepGoing: options.keepGoing,
    });
    return result.failed.length > 0 ? 1 : 0;
  } catch (error) {
    if (error instanceof GateUsageError) {
      process.stderr.write(`gates: ${error.message}\n`);
      return 2;
    }
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    process.stderr.write(`gates: ${message}\n`);
    return 1;
  }
};
