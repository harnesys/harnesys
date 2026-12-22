import {
  DEFAULT_SHELL_TIMEOUT_MS,
  MAX_SHELL_TIMEOUT_MS,
} from '../../adapters/actions/constants.ts';
import { waitForJobExit } from '../../application/process-jobs/job-wait.ts';
import type {
  ProcessJobMode,
  ProcessJobRecord,
  ProcessJobRegistry,
  ProcessJobStatus,
  ProcessJobTarget,
} from '../../domain/process-job.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { gateShellCommand } from './shell-gate.ts';
import { runOnHost } from './shell-host.ts';
import {
  type SshTargetResolver,
  TOOL_TARGET_SCHEMA,
  type ToolTargetInput,
  tryResolveRegistryTarget,
} from './terminal-targets.ts';
export interface ShellOptions {
  timeout?: number;
  allowlist?: readonly string[];
  blocklist?: readonly string[];
}
export interface ShellExecuteInput {
  command: string;
  timeout_ms?: number;
  run_in_background?: boolean;
  block_until_ms?: number;
  open_in_terminal?: boolean;
  target?: ToolTargetInput;
}
export interface ShellBlockingResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}
export interface ShellBackgroundResult {
  jobId: string;
  mode: ProcessJobMode;
  status: ProcessJobStatus;
  title: string;
}
export interface ShellStartErrorResult {
  jobId: '';
  error: string;
}
export type ShellWaitedResult = ShellBlockingResult & {
  jobId: string;
  mode: ProcessJobMode;
  status: ProcessJobStatus;
};
export interface ShellWaitTimeoutResult {
  jobId: string;
  mode: ProcessJobMode;
  status: 'running';
  outputSoFar: string;
  timedOutWaiting: true;
}
export interface ShellHandoffResult {
  kind: 'handoff';
  jobId: string;
  mode: ProcessJobMode;
  outputSoFar: string;
  hint: string;
}
export interface ShellBlockingArgs {
  command: string;
  timeoutMs: number;
  ctx: ToolContext;
  ports: ShellPorts;
  mode: ProcessJobMode;
  target?: ProcessJobTarget;
}
export interface ShellBackgroundArgs {
  input: ShellExecuteInput;
  ctx: ToolContext;
  ports: ShellPorts;
  mode: ProcessJobMode;
  target?: ProcessJobTarget;
}
export interface ShellPorts {
  jobs?: ProcessJobRegistry;
  onPtyJob?: (record: ProcessJobRecord) => void;
  reportJobExit?: (record: ProcessJobRecord) => void;
  resolveOrgId?: () => string | undefined;
  resolveThreadId?: () => string | undefined;
  sshHostApproved?: (host: string) => boolean | Promise<boolean>;
  resolveSshTarget?: SshTargetResolver;
}
export function shell(options: ShellOptions = {}, ports: ShellPorts = {}): ToolDefinition {
  const defaultTimeout = options.timeout ?? DEFAULT_SHELL_TIMEOUT_MS;
  const allowlist = options.allowlist ?? [];
  const blocklist = options.blocklist ?? [];
  return tool('shell', {
    group: 'core',
    ...(ports.reportJobExit === undefined ? {} : { guidance: ['delegation'] as const }),
    description:
      'Run a shell command with cwd fixed to the thread workdir. Uses bash when installed, POSIX sh otherwise; no login rc files are sourced.' +
      (ports.reportJobExit === undefined
        ? ''
        : ' A command left running in the background (run_in_background, block_until_ms: 0, or a timeout handoff) reports its exit into this thread as a message, so end the turn instead of waiting for it.'),
    operations: ['process'],
    sideEffect: 'write',
    input: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        timeout_ms: { type: 'integer', minimum: 1 },
        run_in_background: { type: 'boolean' },
        block_until_ms: { type: 'integer', minimum: 0 },
        open_in_terminal: { type: 'boolean' },
        target: TOOL_TARGET_SCHEMA,
      },
      required: ['command'],
    },
    gate: async (input, scope) => {
      const parsedGate = input as ShellExecuteInput;
      const host = parsedGate.target?.kind === 'ssh' ? parsedGate.target.host : undefined;
      if (
        host !== undefined &&
        ports.sshHostApproved !== undefined &&
        !(await ports.sshHostApproved(host))
      ) {
        return { decision: 'ask' as const };
      }
      return gateShellCommand(input, allowlist, blocklist, {
        cwd: scope?.cwd,
        paths: { threadDir: scope?.paths?.threadDir },
      });
    },
    async execute(input, ctx) {
      const parsed = input as ShellExecuteInput;
      const timeoutMs = Math.min(
        Math.max(1, parsed.timeout_ms ?? defaultTimeout),
        MAX_SHELL_TIMEOUT_MS,
      );
      const mode: ProcessJobMode = parsed.open_in_terminal === true ? 'pty' : 'pipes';
      const background = parsed.run_in_background === true || parsed.block_until_ms === 0;
      const { target, error } = await tryResolveRegistryTarget(
        parsed.target,
        ports.resolveSshTarget,
      );
      if (error !== undefined) {
        return { jobId: '', error };
      }
      const effectiveTarget = target ?? ctx.process;
      if (mode === 'pty' && effectiveTarget?.kind === 'container') {
        const failed: ShellStartErrorResult = {
          jobId: '',
          error: 'container mode does not support open_in_terminal (host profile required)',
        };
        return failed;
      }
      if (!background && parsed.block_until_ms === undefined) {
        return runBlocking({
          command: parsed.command,
          timeoutMs,
          ctx,
          ports,
          mode,
          target: effectiveTarget,
        });
      }
      return runBackground({ input: parsed, ctx, ports, mode, target: effectiveTarget });
    },
  });
}
function requireJobs(jobs: ProcessJobRegistry | undefined): ProcessJobRegistry {
  if (!jobs) {
    throw new Error('shell background jobs unavailable: ProcessJobRegistry not wired');
  }
  return jobs;
}
const watchedExits = new WeakMap<ProcessJobRegistry, Set<string>>();
function watchJobExit(
  registry: ProcessJobRegistry,
  report: ((record: ProcessJobRecord) => void) | undefined,
  jobId: string,
): void {
  if (report === undefined) {
    return;
  }
  const watched = watchedExits.get(registry) ?? new Set<string>();
  watchedExits.set(registry, watched);
  if (watched.has(jobId)) {
    return;
  }
  watched.add(jobId);
  registry.subscribe(
    jobId,
    () => {},
    () => {
      if (!watched.delete(jobId)) {
        return;
      }
      const record = registry.get(jobId);
      if (record !== null) {
        report(record);
      }
    },
  );
  const settled = registry.get(jobId);
  if (settled !== null && settled.status !== 'running' && watched.delete(jobId)) {
    report(settled);
  }
}
async function runBlocking(
  args: ShellBlockingArgs,
): Promise<ShellBlockingResult | ShellHandoffResult> {
  const { command, timeoutMs, ctx, ports, mode, target } = args;
  if (mode === 'pipes' && target === undefined && ports.jobs === undefined) {
    return runOnHost(command, timeoutMs, ctx.cwd, {
      signal: ctx.signal,
      env: ctx.env,
    });
  }
  const registry = requireJobs(ports.jobs);
  const started = performance.now();
  const orgId = ports.resolveOrgId?.();
  const record = registry.start({
    cwd: ctx.cwd,
    command,
    mode,
    env: ctx.env,
    orgId,
    ...(ports.resolveThreadId?.() === undefined ? {} : { threadId: ports.resolveThreadId?.() }),
    ...(ports.reportJobExit === undefined ? {} : { notifyOnExit: true }),
    ...(target === undefined ? {} : { process: target }),
  });
  if (mode === 'pty') {
    ports.onPtyJob?.(record);
  }
  await waitForJobExit(registry, record.id, timeoutMs, ctx.signal);
  if (ctx.signal?.aborted === true) {
    registry.kill(record.id);
    throw new Error('shell aborted');
  }
  const final = registry.get(record.id);
  if (!final || final.status === 'running') {
    watchJobExit(registry, ports.reportJobExit, record.id);
    return {
      kind: 'handoff',
      jobId: record.id,
      mode: record.mode,
      outputSoFar: registry.read(record.id)?.text ?? '',
      hint: `Command still running after ${timeoutMs}ms timeout; moved to background. Read output later with terminal_read(session: "${record.id}"). Do not start a duplicate.`,
    };
  }
  return {
    exitCode: final.exitCode,
    stdout: registry.read(record.id)?.text ?? '',
    stderr: '',
    durationMs: Math.round(performance.now() - started),
  };
}
async function runBackground(
  args: ShellBackgroundArgs,
): Promise<
  ShellBackgroundResult | ShellStartErrorResult | ShellWaitedResult | ShellWaitTimeoutResult
> {
  const { input: parsed, ctx, ports, mode, target } = args;
  const registry = requireJobs(ports.jobs);
  const started = performance.now();
  const orgId = ports.resolveOrgId?.();
  let record: ProcessJobRecord;
  try {
    record = registry.start({
      cwd: ctx.cwd,
      command: parsed.command,
      mode,
      env: ctx.env,
      orgId,
      ...(ports.resolveThreadId?.() === undefined ? {} : { threadId: ports.resolveThreadId?.() }),
      ...(ports.reportJobExit === undefined ? {} : { notifyOnExit: true }),
      ...(target === undefined ? {} : { process: target }),
    });
  } catch (err) {
    return {
      jobId: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (mode === 'pty') {
    ports.onPtyJob?.(record);
  }
  const waitMs = parsed.block_until_ms ?? 0;
  if (!(waitMs > 0)) {
    watchJobExit(registry, ports.reportJobExit, record.id);
    return { jobId: record.id, mode: record.mode, status: record.status, title: record.title };
  }
  await waitForJobExit(registry, record.id, waitMs, ctx.signal);
  const final = registry.get(record.id);
  const text = registry.read(record.id)?.text ?? '';
  const durationMs = Math.round(performance.now() - started);
  if (final && final.status !== 'running') {
    return {
      jobId: record.id,
      mode: final.mode,
      status: final.status,
      exitCode: final.exitCode,
      stdout: text,
      stderr: '',
      durationMs,
    };
  }
  watchJobExit(registry, ports.reportJobExit, record.id);
  return {
    jobId: record.id,
    mode: record.mode,
    status: 'running',
    outputSoFar: text,
    timedOutWaiting: true,
  };
}
