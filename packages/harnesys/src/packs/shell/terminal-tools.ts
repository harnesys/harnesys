import type {
  ProcessJobMode,
  ProcessJobRecord,
  ProcessJobStatus,
  ProcessJobTarget,
} from '../../domain/process-job.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { watchJobExit } from './job-exit-watch.ts';
import { jobOutputDir } from './shell-output.ts';
import { terminalControlTools } from './terminal-control-tools.ts';
import { forwardTools } from './terminal-forward.ts';
import {
  sshAskGate,
  sshHostOf,
  type TerminalSessionPorts,
  TOOL_TARGET_SCHEMA,
  type ToolTargetInput,
  tryResolveRegistryTarget,
} from './terminal-targets.ts';

function jobs(ports: TerminalSessionPorts) {
  return ports.jobs;
}
export interface TerminalSpawnInput {
  name?: string;
  command: string;
  target?: ToolTargetInput;
  mode?: ProcessJobMode;
  sticky?: boolean;
}
export interface TerminalSpawnResult {
  sessionId: string;
  name?: string;
  mode: ProcessJobMode;
  status: ProcessJobStatus;
  outputFile?: string;
  reused?: boolean;
  error?: string;
}
function namedSessionResult(
  ports: TerminalSessionPorts,
  orgId: string | undefined,
  name: string | undefined,
  sticky: boolean,
): TerminalSpawnResult | null {
  if (name === undefined || name === '') {
    return null;
  }
  const existing = jobs(ports).getByName(orgId, name);
  if (existing === null) {
    return null;
  }
  if (sticky && existing.status === 'running') {
    return { ...toResult(existing), reused: true };
  }
  return {
    sessionId: existing.id,
    mode: existing.mode,
    status: existing.status,
    error: `session name already in use: ${name}`,
  };
}
interface SpawnSessionArgs {
  ports: TerminalSessionPorts;
  parsed: TerminalSpawnInput;
  ctx: ToolContext;
  orgId: string | undefined;
  name: string | undefined;
  target: ProcessJobTarget | undefined;
}
function spawnSession(args: SpawnSessionArgs): ProcessJobRecord {
  const { ports, parsed, ctx, orgId, name, target } = args;
  return ports.jobs.start({
    cwd: ctx.cwd,
    command: parsed.command,
    mode: parsed.mode ?? 'pty',
    title: name ?? parsed.command.slice(0, 60),
    env: ctx.env,
    outputDir: jobOutputDir(ctx),
    ...(orgId === undefined ? {} : { orgId }),
    ...(ctx.threadId === undefined ? {} : { threadId: ctx.threadId }),
    ...(ctx.agentId === undefined ? {} : { agentId: ctx.agentId }),
    ...(name === undefined || name === '' ? {} : { name }),
    origin: 'agent',
    ...(ports.reportJobExit === undefined ? {} : { notifyOnExit: true }),
    ...(target === undefined ? {} : { process: target }),
  });
}
function toResult(record: ProcessJobRecord): TerminalSpawnResult {
  return {
    sessionId: record.id,
    ...(record.name === undefined ? {} : { name: record.name }),
    mode: record.mode,
    status: record.status,
    ...(record.outputFile === undefined ? {} : { outputFile: record.outputFile }),
  };
}
export function terminalTools(ports: TerminalSessionPorts): ToolDefinition[] {
  const spawnGate = (input: unknown) =>
    sshAskGate(sshHostOf((input as TerminalSpawnInput).target), ports);
  return [
    tool('terminal_spawn', {
      group: 'core',
      description:
        'Start a named terminal session (interactive shell, ssh, REPL) and return { sessionId, name?, mode, status, outputFile?, reused?, error? }. The session persists across calls and is listed in the org terminal list. Default mode is pty with the login shell (sources login rc files); pipes mode runs the command without a PTY. Output streams as plain text to outputFile (readable while running). Names are unique per org while the job exists: reusing an existing name fails with error "session name already in use" unless sticky:true and the session is still running (then reused:true). The session is shared in the user sidebar and the user can open and type in it. An ssh target whose host is a registered Harnesys host name reuses that saved connection and its ControlMaster; a raw hostname opens an ad-hoc ssh connection. Agent sessions report their exit into this thread when exit reporting is available.',
      operations: ['process'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description:
              'Optional session name unique within the org; calls can address the session by this name or by session id. A running named session with sticky: true is reused instead of starting a duplicate.',
          },
          command: {
            type: 'string',
            description:
              'Command to start (for example an interactive shell, ssh or REPL). In PTY mode it runs under the login shell; in pipes mode it runs as a shell command line.',
          },
          target: {
            ...TOOL_TARGET_SCHEMA,
            description:
              'Where to start the session; default is the run process target. container targets do not support PTY sessions.',
          },
          mode: {
            type: 'string',
            enum: ['pty', 'pipes'],
            description: 'Session process mode; default "pty" (interactive terminal).',
          },
          sticky: {
            type: 'boolean',
            description:
              'Reuse an already running session with the same name and return reused: true instead of an error.',
          },
        },
        required: ['command'],
      },
      gate: spawnGate,
      async execute(input, ctx) {
        const parsed = input as TerminalSpawnInput;
        const orgId = ports.resolveOrgId?.();
        const name = parsed.name?.trim();
        const named = namedSessionResult(ports, orgId, name, parsed.sticky === true);
        if (named !== null) {
          return named;
        }
        const { target, error } = await tryResolveRegistryTarget(
          parsed.target ?? ctx.process,
          ports.resolveSshTarget,
        );
        if (error !== undefined) {
          return { sessionId: '', error };
        }
        if (parsed.mode === 'pty' && target?.kind === 'container') {
          return { sessionId: '', error: 'container mode does not support pty sessions' };
        }
        const record = spawnSession({ ports, parsed, ctx, orgId, name, target });
        ports.onSessionSpawned?.(record);
        watchJobExit(ports.jobs, ports.reportJobExit, record.id);
        return toResult(record);
      },
    }),
    ...terminalControlTools(ports),
    ...forwardTools(ports),
  ];
}
