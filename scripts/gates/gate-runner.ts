import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  createDependencyResolver,
  type DependencyResolver,
} from './gate-deps.ts';
import {
  createFileHasher,
  createRepoIndex,
  resolveInputFiles,
  type RepoIndex,
} from './gate-files.ts';
import { acquireGateLock, acquireGateSlot } from './gate-locks.ts';
import {
  buildPassedEntry,
  evaluateFreshness,
  loadGateState,
  updateGateStateEntry,
  type FingerprintContext,
} from './gate-state.ts';
import type { GateDefinition, GateStateEntry, GateStateFile } from './gate-types.ts';
import {
  renderLiveFrame,
  type FrameTone,
  type LiveStatus,
} from './gate-ui.ts';

export interface RunCommandOptions {
  readonly root: string;
  readonly selected: readonly GateDefinition[];
  readonly skippedBySelector: number;
  readonly skippedByAffected?: number;
  readonly state: GateStateFile | undefined;
  readonly force: boolean;
  readonly noCache: boolean;
  readonly jobs: number;
  readonly verbose: boolean;
  readonly plain?: boolean;
  readonly keepGoing?: boolean;
}

export interface RunCommandResult {
  readonly passed: readonly string[];
  readonly failed: readonly string[];
  readonly fresh: readonly string[];
  readonly cancelled: readonly string[];
  readonly notRun: readonly string[];
  readonly totalMs: number;
}

const useColor = () => process.stdout.isTTY && !process.env.NO_COLOR;

const color = (code: string, text: string): string =>
  useColor() ? `\x1b[${code}m${text}\x1b[0m` : text;

const TONE_CODES: Record<FrameTone, string> = {
  title: '1;36',
  ok: '32',
  run: '36',
  fail: '31',
  warn: '33',
  dim: '2',
};

const formatDuration = (ms: number): string => {
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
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

const safeLogName = (id: string): string => id.replace(/[^a-zA-Z0-9._-]+/g, '__');

interface GateOutput {
  readonly exitCode: number;
  readonly output: string;
  readonly durationMs: number;
}

interface TrackedProcess {
  readonly pid: number;
  kill(signal?: NodeJS.Signals): void;
}

const killProcessTree = (proc: TrackedProcess): void => {
  if (process.platform === 'win32') {
    try {
      Bun.spawnSync(['taskkill', '/PID', String(proc.pid), '/T', '/F'], {
        stdout: 'ignore',
        stderr: 'ignore',
      });
    } catch {
      // Fall through to proc.kill.
    }
    try {
      proc.kill();
    } catch {
      // Already gone.
    }
    return;
  }

  try {
    const ps = Bun.spawnSync(['ps', '-ax', '-o', 'pid=,ppid='], {
      stdout: 'pipe',
      stderr: 'ignore',
    });
    if (ps.exitCode === 0) {
      const children = new Map<number, number[]>();
      for (const line of ps.stdout.toString().split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length !== 2) {
          continue;
        }
        const pid = Number(parts[0]);
        const ppid = Number(parts[1]);
        if (!Number.isInteger(pid) || !Number.isInteger(ppid)) {
          continue;
        }
        const list = children.get(ppid);
        if (list) {
          list.push(pid);
        } else {
          children.set(ppid, [pid]);
        }
      }
      const descendants: number[] = [];
      const visit = (pid: number) => {
        for (const child of children.get(pid) ?? []) {
          visit(child);
          descendants.push(child);
        }
      };
      visit(proc.pid);
      for (const pid of descendants) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // Already gone.
        }
      }
    }
  } catch {
    // Best effort: still signal the direct child below.
  }
  try {
    proc.kill('SIGTERM');
  } catch {
    // Already gone.
  }
};

const executeGate = async (
  root: string,
  gate: GateDefinition,
  activeProcesses?: Map<string, TrackedProcess>,
): Promise<GateOutput> => {
  const startedAt = performance.now();
  try {
    const proc = Bun.spawn([...gate.command], {
      cwd: join(root, gate.cwd ?? '.'),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    activeProcesses?.set(gate.id, proc);
    try {
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      const output = [stdout, stderr].filter((part) => part.length > 0).join(
        stdout.length > 0 && stderr.length > 0 && !stdout.endsWith('\n') ? '\n' : '',
      );
      return { exitCode, output, durationMs: performance.now() - startedAt };
    } finally {
      activeProcesses?.delete(gate.id);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: 127,
      output: `failed to start: ${message}\n`,
      durationMs: performance.now() - startedAt,
    };
  }
};

interface MutableLiveGate {
  readonly id: string;
  readonly group: string;
  status: LiveStatus;
  startedAt?: number;
  durationMs?: number;
  finishedAt?: number;
}

interface FailureRecord {
  readonly gate: GateDefinition;
  readonly result: GateOutput;
  readonly logRel: string;
}

export const runSelectedGates = async (options: RunCommandOptions): Promise<RunCommandResult> => {
  const { root, selected, state, force, noCache, jobs, verbose } = options;
  const keepGoing = options.keepGoing ?? false;
  const startedAt = performance.now();
  const index: RepoIndex = createRepoIndex(root);
  const hasher = createFileHasher(root);
  const ctx: FingerprintContext = {
    resolve: (gate) => resolveInputFiles(gate.inputs, index),
    hash: (path) => hasher.hash(path),
  };

  let dependencyResolver: DependencyResolver | undefined;
  const getDependencyResolver = (): DependencyResolver => {
    dependencyResolver ??= createDependencyResolver(root, index.files);
    return dependencyResolver;
  };

  const toRun: GateDefinition[] = [];
  const fresh: GateDefinition[] = [];

  for (const gate of selected) {
    if (noCache || force) {
      toRun.push(gate);
      continue;
    }
    const freshness = evaluateFreshness(gate, state?.gates[gate.id], ctx);
    if (freshness.fresh) {
      fresh.push(gate);
    } else {
      toRun.push(gate);
    }
  }

  const idWidth = Math.max(12, ...selected.map((gate) => gate.id.length));
  const write = (text: string) => {
    process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  };
  const label = (kind: 'PASS' | 'FAIL' | 'SKIP', text: string): string => {
    if (kind === 'PASS') {
      return color('32', text);
    }
    if (kind === 'FAIL') {
      return color('31', text);
    }
    return color('33', text);
  };

  const useLive =
    !options.plain &&
    Boolean(process.stdout.isTTY) &&
    !process.env.CI &&
    process.env.TERM !== 'dumb' &&
    process.env.GATES_NO_TUI !== '1' &&
    toRun.length > 0;

  const outcomes = new Map<string, 'passed' | 'failed' | 'fresh' | 'cancelled'>();
  for (const gate of fresh) {
    outcomes.set(gate.id, 'fresh');
  }

  if (!useLive) {
    write(
      `gates: ${selected.length} selected, ${toRun.length} to run, ${fresh.length} fresh` +
        (options.skippedBySelector > 0 ? `, ${options.skippedBySelector} skipped by selector` : '') +
        ((options.skippedByAffected ?? 0) > 0
          ? `, ${options.skippedByAffected} unaffected skipped`
          : ''),
    );
    for (const gate of fresh) {
      const entry = state?.gates[gate.id];
      const details = entry
        ? `fresh, passed ${formatAge(entry.finishedAt)} (${formatDuration(entry.durationMs)})`
        : 'fresh';
      write(
        `${label('SKIP', 'SKIP')}  ${gate.id.padEnd(idWidth)}  ${color('2', details)}`,
      );
    }
  }

  const liveGates: MutableLiveGate[] = selected.map((gate) =>
    outcomes.get(gate.id) === 'fresh'
      ? {
          id: gate.id,
          group: gate.group,
          status: 'fresh',
          durationMs: state?.gates[gate.id]?.durationMs,
          finishedAt: 0,
        }
      : {
          id: gate.id,
          group: gate.group,
          status: 'pending',
        },
  );
  const liveById = new Map(liveGates.map((gate) => [gate.id, gate]));

  let liveStarted = false;
  let liveStopped = false;
  let renderedLineCount = 0;
  let liveTimer: ReturnType<typeof setInterval> | undefined;

  const paintFrameLine = (line: { text: string; tone?: FrameTone }): string => {
    if (!useColor() || !line.tone) {
      return line.text;
    }
    return `\x1b[${TONE_CODES[line.tone]}m${line.text}\x1b[0m`;
  };

  const drawLive = () => {
    if (!useLive || liveStopped) {
      return;
    }
    const now = performance.now();
    const frame = renderLiveFrame({
      gates: liveGates,
      skippedBySelector: options.skippedBySelector,
      skippedByAffected: options.skippedByAffected,
      startedAt,
      now,
      frame: Math.floor((now - startedAt) / 100),
      width: process.stdout.columns || 80,
      height: process.stdout.rows || 30,
    });
    const lines = frame.map((line) => paintFrameLine(line));
    let output = '';
    if (renderedLineCount > 0) {
      output += `\r\x1b[${renderedLineCount}A\x1b[J`;
    }
    output += `${lines.join('\n')}\n`;
    renderedLineCount = lines.length;
    process.stdout.write(output);
  };

  const startLive = () => {
    liveStarted = true;
    process.stdout.write('\x1b[?25l');
    liveTimer = setInterval(drawLive, 100);
    drawLive();
  };

  const stopLive = () => {
    if (!liveStarted || liveStopped) {
      return;
    }
    liveStopped = true;
    if (liveTimer !== undefined) {
      clearInterval(liveTimer);
    }
    if (renderedLineCount > 0) {
      process.stdout.write(`\r\x1b[${renderedLineCount}A\x1b[J`);
      renderedLineCount = 0;
    }
    process.stdout.write('\x1b[?25h');
  };

  if (useLive) {
    startLive();
  }

  const activeProcesses = new Map<string, TrackedProcess>();
  const killedGateIds = new Set<string>();
  const failureRecords = new Map<string, FailureRecord>();
  const verboseRecords = new Map<string, string>();
  let stopRequested = false;

  const abortRunningGates = () => {
    for (const [id, proc] of activeProcesses) {
      killedGateIds.add(id);
      outcomes.set(id, 'cancelled');
      const gate = liveById.get(id);
      if (gate && gate.status === 'running') {
        gate.status = 'cancelled';
        gate.durationMs =
          gate.startedAt === undefined ? 0 : performance.now() - gate.startedAt;
        gate.finishedAt = Date.now();
      }
      killProcessTree(proc);
    }
    drawLive();
  };

  const onSignal = () => {
    for (const proc of activeProcesses.values()) {
      killProcessTree(proc);
    }
    stopLive();
    process.exit(130);
  };
  if (useLive) {
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
  }

  const shouldAbort = () => stopRequested;

  const runOne = async (gate: GateDefinition): Promise<void> => {
    const liveGate = liveById.get(gate.id);
    let gateLock: (() => void) | undefined;

    // Serialize concurrent runs of the same gate and reuse the first pass.
    if (!noCache && !force) {
      const acquired = await acquireGateLock(
        root,
        `gate-${safeLogName(gate.id)}`,
        'local',
        { shouldAbort },
      );
      if (acquired === null) {
        return;
      }
      gateLock = acquired;
      const latest = loadGateState(root);
      const freshness = evaluateFreshness(gate, latest.gates[gate.id], ctx);
      if (freshness.fresh) {
        gateLock();
        gateLock = undefined;
        outcomes.set(gate.id, 'fresh');
        const entry = latest.gates[gate.id];
        if (useLive && liveGate) {
          liveGate.status = 'fresh';
          liveGate.durationMs = entry?.durationMs;
          liveGate.finishedAt = 0;
          drawLive();
        } else if (!useLive) {
          write(
            `${label('SKIP', 'SKIP')}  ${gate.id.padEnd(idWidth)}  ${color(
              '2',
              `fresh (concurrent pass${entry ? `, ${formatDuration(entry.durationMs)}` : ''})`,
            )}`,
          );
        }
        return;
      }
    }

    let releaseHeavy: (() => void) | undefined;
    let releaseSlot: (() => void) | undefined;
    try {
      if (gate.heavy) {
        const acquiredHeavy = await acquireGateLock(root, 'heavy', 'shared', { shouldAbort });
        if (acquiredHeavy === null) {
          return;
        }
        releaseHeavy = acquiredHeavy;
      }
      const acquiredSlot = await acquireGateSlot(root, { shouldAbort });
      if (acquiredSlot === null) {
        return;
      }
      releaseSlot = acquiredSlot;

      if (useLive && liveGate) {
        liveGate.status = 'running';
        liveGate.startedAt = performance.now();
        drawLive();
      }

      const result = await executeGate(root, gate, activeProcesses);
      if (killedGateIds.has(gate.id) || outcomes.get(gate.id) === 'cancelled') {
        outcomes.set(gate.id, 'cancelled');
        if (useLive && liveGate) {
          liveGate.status = 'cancelled';
          liveGate.durationMs = result.durationMs;
          liveGate.finishedAt = Date.now();
          drawLive();
        } else if (!useLive) {
          write(`${color('2', 'STOP')}  ${gate.id.padEnd(idWidth)}  interrupted`);
        }
        return;
      }

      const passed = result.exitCode === 0;
      if (!passed && !keepGoing && !stopRequested) {
        stopRequested = true;
        abortRunningGates();
      }

      if (!noCache && state) {
        const passedEntry: GateStateEntry | undefined = passed
          ? buildPassedEntry(
              gate,
              ctx,
              gate.dependencyRoots ? getDependencyResolver() : undefined,
              result.durationMs,
            )
          : undefined;
        await updateGateStateEntry(
          root,
          gate.id,
          (previous) =>
            passedEntry ?? {
              status: 'failed',
              fingerprint: previous?.fingerprint ?? '',
              ...(previous?.dependencyFiles
                ? { dependencyFiles: previous.dependencyFiles }
                : {}),
              durationMs: result.durationMs,
              finishedAt: new Date().toISOString(),
            },
          state,
        );
      }

      outcomes.set(gate.id, passed ? 'passed' : 'failed');
      const duration = formatDuration(result.durationMs);
      const logRel = `.cache/gates/logs/${safeLogName(gate.id)}.log`;
      if (!passed) {
        try {
          mkdirSync(dirname(join(root, logRel)), { recursive: true });
          writeFileSync(join(root, logRel), `$ ${gate.command.join(' ')}\n\n${result.output}`);
        } catch {
          // A log write failure must not hide the gate failure itself.
        }
      }

      if (!passed) {
        failureRecords.set(gate.id, { gate, result, logRel });
      }

      if (useLive) {
        if (liveGate) {
          liveGate.status = passed ? 'passed' : 'failed';
          liveGate.durationMs = result.durationMs;
          liveGate.finishedAt = Date.now();
          drawLive();
        }
        if (verbose && passed && result.output.length > 0) {
          verboseRecords.set(gate.id, result.output);
        }
        return;
      }

      if (passed) {
        write(`${label('PASS', 'PASS')}  ${gate.id.padEnd(idWidth)}  ${duration}`);
        if (verbose && result.output.length > 0) {
          write(result.output.trimEnd());
        }
        return;
      }

      write(`${label('FAIL', 'FAIL')}  ${gate.id.padEnd(idWidth)}  ${duration}`);
      if (result.output.trim().length > 0) {
        write(result.output.trimEnd());
      }
      write(color('2', `rerun: bun run gates --only ${gate.id}`));
      write(color('2', `log: ${logRel}`));
    } finally {
      releaseHeavy?.();
      releaseSlot?.();
      gateLock?.();
    }
  };

  const orderedToRun = [...toRun].sort(
    (left, right) => Number(left.heavy ?? false) - Number(right.heavy ?? false),
  );
  const workerCount = Math.max(1, Math.min(jobs, orderedToRun.length));
  let nextIndex = 0;
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      if (stopRequested) {
        return;
      }
      const indexInQueue = nextIndex;
      nextIndex += 1;
      const gate = orderedToRun[indexInQueue];
      if (gate === undefined) {
        return;
      }
      await runOne(gate);
    }
  });

  try {
    await Promise.all(workers);
  } finally {
    if (useLive) {
      stopLive();
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    }
  }

  const passedIds = selected
    .map((gate) => gate.id)
    .filter((id) => outcomes.get(id) === 'passed');
  const failedIds = selected
    .map((gate) => gate.id)
    .filter((id) => outcomes.get(id) === 'failed');
  const freshIds = selected
    .map((gate) => gate.id)
    .filter((id) => outcomes.get(id) === 'fresh');
  const cancelledIds = selected
    .map((gate) => gate.id)
    .filter((id) => outcomes.get(id) === 'cancelled');
  const notRunIds = selected
    .map((gate) => gate.id)
    .filter((id) => !outcomes.has(id));
  const stopped = !keepGoing && failedIds.length > 0;
  const totalMs = performance.now() - startedAt;
  const summaryParts = [
    `${passedIds.length} passed`,
    `${freshIds.length} fresh`,
    `${failedIds.length} failed`,
    ...(cancelledIds.length > 0 ? [`${cancelledIds.length} cancelled`] : []),
    ...(notRunIds.length > 0 ? [`${notRunIds.length} not run`] : []),
  ];
  const summaryLine =
    (stopped ? 'stopped on first failure | ' : '') +
    (useLive ? '' : `${selected.length} selected, `) +
    summaryParts.join(', ') +
    (options.skippedBySelector > 0 ? `, ${options.skippedBySelector} skipped` : '') +
    ((options.skippedByAffected ?? 0) > 0
      ? `, ${options.skippedByAffected} unaffected skipped`
      : '') +
    ` | ${formatDuration(totalMs)}`;

  const writeFailureBlock = (includeOutput: boolean) => {
    if (failedIds.length === 0) {
      return;
    }
    write('');
    write(color('31', 'failed gates:'));
    for (const id of failedIds) {
      const record = failureRecords.get(id);
      const gate = selected.find((entry) => entry.id === id);
      write(
        `  ✗ ${id}  (${gate?.title ?? id})  ${formatDuration(record?.result.durationMs ?? 0)}`,
      );
      write(color('2', `    rerun: bun run gates --only ${id}`));
      if (record) {
        write(color('2', `    log: ${record.logRel}`));
        if (includeOutput && record.result.output.trim().length > 0) {
          write(record.result.output.trimEnd());
        }
      }
    }
  };

  if (useLive) {
    write(`gates: ${summaryLine}`);
    const groupOrder = new Map<
      string,
      { passed: number; fresh: number; failed: number; cancelled: number; notRun: number }
    >();
    for (const gate of selected) {
      const outcome = outcomes.get(gate.id);
      const counts =
        groupOrder.get(gate.group) ?? { passed: 0, fresh: 0, failed: 0, cancelled: 0, notRun: 0 };
      groupOrder.set(gate.group, {
        passed: counts.passed + (outcome === 'passed' ? 1 : 0),
        fresh: counts.fresh + (outcome === 'fresh' ? 1 : 0),
        failed: counts.failed + (outcome === 'failed' ? 1 : 0),
        cancelled: counts.cancelled + (outcome === 'cancelled' ? 1 : 0),
        notRun: counts.notRun + (outcome === undefined ? 1 : 0),
      });
    }
    for (const [group, counts] of groupOrder) {
      const parts: string[] = [];
      if (counts.passed > 0) {
        parts.push(`${counts.passed} passed`);
      }
      if (counts.fresh > 0) {
        parts.push(`${counts.fresh} fresh`);
      }
      if (counts.failed > 0) {
        parts.push(`${counts.failed} failed`);
      }
      if (counts.cancelled > 0) {
        parts.push(`${counts.cancelled} cancelled`);
      }
      if (counts.notRun > 0) {
        parts.push(`${counts.notRun} not run`);
      }
      if (parts.length === 0) {
        continue;
      }
      const incomplete = counts.cancelled > 0 || counts.notRun > 0;
      const icon = counts.failed > 0 ? '✗' : incomplete ? '○' : '✓';
      const tone = counts.failed > 0 ? '31' : incomplete ? '2' : '32';
      write(color(tone, `  ${icon} ${group.padEnd(9)} ${parts.join(', ')}`));
    }

    if (verbose) {
      for (const gate of selected) {
        const output = verboseRecords.get(gate.id);
        if (output && output.trim().length > 0) {
          write(`── ${gate.id}`);
          write(output.trimEnd());
        }
      }
    }

    writeFailureBlock(true);
    return {
      passed: passedIds,
      failed: failedIds,
      fresh: freshIds,
      cancelled: cancelledIds,
      notRun: notRunIds,
      totalMs,
    };
  }

  write('');
  write(`gates: ${summaryLine}`);
  writeFailureBlock(false);

  return {
    passed: passedIds,
    failed: failedIds,
    fresh: freshIds,
    cancelled: cancelledIds,
    notRun: notRunIds,
    totalMs,
  };
};
