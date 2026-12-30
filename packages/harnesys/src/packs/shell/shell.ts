import {
  DEFAULT_SHELL_TIMEOUT_MS,
  MAX_SHELL_TIMEOUT_MS,
} from '../../adapters/actions/constants.ts';
import { hostAgentWritePaths } from '../../application/os-sandbox-spawn.ts';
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
import { watchJobExit } from './job-exit-watch.ts';
import { shellDescription, shellInputSchema } from './shell-contract.ts';
import { gateShellCommand } from './shell-gate.ts';
import { runOnHost } from './shell-host.ts';
import {
  handoffHint,
  jobInputOf,
  requireCommand,
  runShellJobAction,
  type ShellJobAction,
} from './shell-jobs.ts';
import {
  clipStreamsForBudget,
  jobOutputDir,
  streamSnapshot,
  streamSnapshotOf,
} from './shell-output.ts';
import {
  type SshTargetResolver,
  type ToolTargetInput,
  tryResolveRegistryTarget,
} from './terminal-targets.ts';
export interface ShellOptions {
  timeout?: number;
  allowlist?: readonly string[];
  blocklist?: readonly string[];
}
export interface ShellExecuteInput {
  command?: string;
  job_id?: string;
  action?: ShellJobAction;
  data?: string;
  timeout_ms?: number;
  run_in_background?: boolean;
  open_in_terminal?: boolean;
  target?: ToolTargetInput;
}
export interface ShellBlockingResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  truncated?: boolean;
  outputFile?: string;
}
export interface ShellBackgroundResult {
  jobId: string;
  mode: ProcessJobMode;
  status: ProcessJobStatus;
  title: string;
  outputFile?: string;
}
export interface ShellStartErrorResult {
  jobId: '';
  error: string;
}
export interface ShellHandoffResult {
  kind: 'handoff';
  jobId: string;
  mode: ProcessJobMode;
  status: 'running';
  outputFile?: string;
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
  input: ShellExecuteInput & { command: string };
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
  const effectiveDefaultTimeout = Math.min(Math.max(1, defaultTimeout), MAX_SHELL_TIMEOUT_MS);
  const allowlist = options.allowlist ?? [];
  const blocklist = options.blocklist ?? [];
  const contract = {
    effectiveDefaultTimeout,
    hasJobs: ports.jobs !== undefined,
    reportsJobExit: ports.reportJobExit !== undefined,
  };
  return tool('shell', {
    group: 'core',
    ...(ports.reportJobExit === undefined ? {} : { guidance: ['delegation'] as const }),
    description: shellDescription(contract),
    operations: ['process'],
    sideEffect: 'write',
    input: shellInputSchema(contract),
    gate: async (input, scope) => {
      const parsedGate = input as ShellExecuteInput;
      if (parsedGate.job_id !== undefined) {
        return undefined;
      }
      const shellGate = gateShellCommand(parsedGate, allowlist, blocklist, {
        cwd: scope?.cwd,
        paths: { threadDir: scope?.paths?.threadDir },
      });
      if (shellGate?.decision === 'deny') {
        return shellGate;
      }
      const host = parsedGate.target?.kind === 'ssh' ? parsedGate.target.host : undefined;
      if (
        host !== undefined &&
        ports.sshHostApproved !== undefined &&
        !(await ports.sshHostApproved(host))
      ) {
        return { decision: 'ask' as const };
      }
      return shellGate;
    },
    async execute(input, ctx) {
      const parsed = input as ShellExecuteInput;
      const jobInput = jobInputOf(parsed);
      if (jobInput !== undefined) {
        return runShellJobAction(jobInput, ports);
      }
      const command = requireCommand(parsed);
      return runCommand(parsed, command, ctx, ports, defaultTimeout);
    },
  });
}
async function runCommand(
  parsed: ShellExecuteInput,
  command: string,
  ctx: ToolContext,
  ports: ShellPorts,
  defaultTimeout: number,
) {
  const timeoutMs = Math.min(
    Math.max(1, parsed.timeout_ms ?? defaultTimeout),
    MAX_SHELL_TIMEOUT_MS,
  );
  const mode: ProcessJobMode = parsed.open_in_terminal === true ? 'pty' : 'pipes';
  const { target, error } = await tryResolveRegistryTarget(parsed.target, ports.resolveSshTarget);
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
  if (parsed.run_in_background === true) {
    return runBackground({
      input: { ...parsed, command },
      ctx,
      ports,
      mode,
      target: effectiveTarget,
    });
  }
  return runBlocking({
    command,
    timeoutMs,
    ctx,
    ports,
    mode,
    target: effectiveTarget,
  });
}
function requireJobs(jobs: ProcessJobRegistry | undefined): ProcessJobRegistry {
  if (!jobs) {
    throw new Error('shell background jobs unavailable: ProcessJobRegistry not wired');
  }
  return jobs;
}
function startJob(
  registry: ProcessJobRegistry,
  ports: ShellPorts,
  ctx: ToolContext,
  args: { command: string; mode: ProcessJobMode; target?: ProcessJobTarget },
): ProcessJobRecord {
  const threadId = ports.resolveThreadId?.();
  const orgId = ports.resolveOrgId?.();
  return registry.start({
    cwd: ctx.cwd,
    command: args.command,
    mode: args.mode,
    env: ctx.env,
    outputDir: jobOutputDir(ctx),
    ...(orgId === undefined ? {} : { orgId }),
    ...(threadId === undefined ? {} : { threadId }),
    ...(ctx.agentId === undefined ? {} : { agentId: ctx.agentId }),
    origin: 'agent',
    ...(ports.reportJobExit === undefined ? {} : { notifyOnExit: true }),
    ...(args.target === undefined ? {} : { process: args.target }),
    ...(ctx.osSandbox === undefined ? {} : { osSandbox: ctx.osSandbox }),
  });
}
function outputOf(
  registry: ProcessJobRegistry,
  jobId: string,
  outputFile: string | undefined,
  ctx: ToolContext,
): Pick<ShellBlockingResult, 'stdout' | 'stderr' | 'truncated' | 'outputFile'> {
  const combined = registry.read(jobId)?.text ?? '';
  const streams = registry.readStreams?.(jobId);
  const marker = (stream: 'stdout' | 'stderr') => (_start: number, omitted: number) =>
    `\n… [${omitted} chars omitted from ${stream}; full output: ${outputFile ?? jobId}] …\n`;
  const stdout =
    streams === null || streams === undefined
      ? streamSnapshotOf(combined)
      : streamSnapshot({
          head: streams.stdoutHead,
          tail: streams.stdout,
          total: streams.stdoutTotal,
        });
  const stderr =
    streams === null || streams === undefined
      ? streamSnapshotOf('')
      : streamSnapshot({
          head: streams.stderrHead,
          tail: streams.stderr,
          total: streams.stderrTotal,
        });
  const clipped = clipStreamsForBudget(stdout, stderr, ctx, marker);
  return {
    stdout: clipped.stdout,
    stderr: clipped.stderr,
    ...(clipped.truncated ? { truncated: true } : {}),
    ...(clipped.truncated && outputFile !== undefined ? { outputFile } : {}),
  };
}
async function runBlocking(
  args: ShellBlockingArgs,
): Promise<ShellBlockingResult | ShellHandoffResult> {
  const { command, timeoutMs, ctx, ports, mode, target } = args;
  if (mode === 'pipes' && target === undefined && ports.jobs === undefined) {
    const result = await runOnHost(command, timeoutMs, ctx.cwd, {
      signal: ctx.signal,
      env: ctx.env,
      osSandbox: ctx.osSandbox,
      writePaths: hostAgentWritePaths({
        cwd: ctx.cwd,
        write: ctx.paths.write,
        threadDir: ctx.paths.threadDir,
      }),
    });
    const marker = () => (_start: number, omitted: number) => `\n… [${omitted} chars omitted] …\n`;
    const clipped = clipStreamsForBudget(
      streamSnapshotOf(result.stdout),
      streamSnapshotOf(result.stderr),
      ctx,
      marker,
    );
    return {
      exitCode: result.exitCode,
      stdout: clipped.stdout,
      stderr: clipped.stderr,
      durationMs: result.durationMs,
      ...(clipped.truncated ? { truncated: true } : {}),
    };
  }
  const registry = requireJobs(ports.jobs);
  const started = performance.now();
  const record = startJob(registry, ports, ctx, { command, mode, target });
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
      status: 'running',
      ...(record.outputFile === undefined ? {} : { outputFile: record.outputFile }),
      hint: handoffHint(record.id, timeoutMs, ports.reportJobExit !== undefined, record.outputFile),
    };
  }
  const output = outputOf(registry, record.id, record.outputFile, ctx);
  return {
    ...output,
    exitCode: final.exitCode,
    durationMs: Math.round(performance.now() - started),
  };
}
async function runBackground(
  args: ShellBackgroundArgs,
): Promise<ShellBackgroundResult | ShellStartErrorResult> {
  const { input: parsed, ctx, ports, mode, target } = args;
  const registry = requireJobs(ports.jobs);
  let record: ProcessJobRecord;
  try {
    record = startJob(registry, ports, ctx, { command: parsed.command, mode, target });
  } catch (err) {
    return {
      jobId: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (mode === 'pty') {
    ports.onPtyJob?.(record);
  }
  watchJobExit(registry, ports.reportJobExit, record.id);
  return {
    jobId: record.id,
    mode: record.mode,
    status: record.status,
    title: record.title,
    ...(record.outputFile === undefined ? {} : { outputFile: record.outputFile }),
  };
}
