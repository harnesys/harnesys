import type {
  ProcessJobMode,
  ProcessJobRecord,
  ProcessJobStatus,
  ProcessJobTarget,
} from '../../domain/process-job.ts';
import type { SideEffect, ToolContext, ToolDefinition, ToolGate } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { watchJobExit } from './job-exit-watch.ts';
import { gateShellCommand } from './shell-gate.ts';
import { jobOutputDir } from './shell-output.ts';
import {
  READ_TIMEOUT_MAX_MS,
  runTerminalKill,
  runTerminalList,
  runTerminalRead,
  runTerminalWrite,
  type TerminalReadInput,
  type TerminalWriteInput,
} from './terminal-control-tools.ts';
import { forwardTools } from './terminal-forward.ts';
import {
  sshAskGate,
  sshHostOf,
  type TerminalSessionPorts,
  TOOL_TARGET_SCHEMA,
  type ToolTargetInput,
  tryResolveRegistryTarget,
} from './terminal-targets.ts';

export const TERMINAL_ACTIONS = ['spawn', 'write', 'read', 'kill', 'list'] as const;
export type TerminalAction = (typeof TERMINAL_ACTIONS)[number];
export interface TerminalSpawnInput {
  name?: string;
  command: string;
  target?: ToolTargetInput;
  mode?: ProcessJobMode;
  sticky?: boolean;
}
export interface TerminalInput extends Omit<TerminalSpawnInput, 'command'> {
  action?: unknown;
  command?: string;
  session?: string;
  sessionId?: string;
  jobId?: string;
  data?: string;
  since?: number;
  until?: string;
  timeout_ms?: number;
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
export interface TerminalSpawnErrorResult {
  sessionId: string;
  error: string;
}
function jobs(ports: TerminalSessionPorts) {
  return ports.jobs;
}
function hasTerminalAction(value: unknown): value is TerminalAction {
  return typeof value === 'string' && (TERMINAL_ACTIONS as readonly unknown[]).includes(value);
}
function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${TERMINAL_ACTIONS.join(', ')}. Use "spawn" with command to start a session, "write" with session and data to send stdin, "read" with session to read output, "kill" with session to stop it, or "list" to list sessions and background jobs.`;
}
function sideEffectForTerminal(input: unknown): SideEffect {
  const action = (input as { action?: unknown } | null | undefined)?.action;
  return action === 'read' || action === 'list' ? 'read' : 'write';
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
  parsed: TerminalInput;
  ctx: ToolContext;
  orgId: string | undefined;
  name: string | undefined;
  target: ProcessJobTarget | undefined;
}
function spawnSession(args: SpawnSessionArgs): ProcessJobRecord {
  const { ports, parsed, ctx, orgId, name, target } = args;
  const command = parsed.command ?? '';
  return ports.jobs.start({
    cwd: ctx.cwd,
    command,
    mode: parsed.mode ?? 'pty',
    title: name ?? command.slice(0, 60),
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
async function executeSpawn(
  ports: TerminalSessionPorts,
  parsed: TerminalInput,
  ctx: ToolContext,
): Promise<TerminalSpawnResult | TerminalSpawnErrorResult> {
  if (typeof parsed.command !== 'string') {
    return {
      sessionId: '',
      error:
        'terminal action "spawn" requires command (string) to start; retry with command, for example an interactive shell, ssh or REPL.',
    };
  }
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
  if ((parsed.mode ?? 'pty') === 'pty' && target?.kind === 'container') {
    return { sessionId: '', error: 'container mode does not support pty sessions' };
  }
  const record = spawnSession({ ports, parsed, ctx, orgId, name, target });
  ports.onSessionSpawned?.(record);
  watchJobExit(ports.jobs, ports.reportJobExit, record.id);
  return toResult(record);
}
export interface TerminalToolsOptions {
  allowlist?: readonly string[];
  blocklist?: readonly string[];
}
export function terminalTools(
  ports: TerminalSessionPorts,
  options: TerminalToolsOptions = {},
): ToolDefinition[] {
  const allowlist = options.allowlist ?? [];
  const blocklist = options.blocklist ?? [];
  const spawnGate: ToolGate = async (input, scope) => {
    const parsed = (input ?? {}) as Partial<TerminalInput>;
    if (parsed.action !== 'spawn') {
      return undefined;
    }
    const shellGate = gateShellCommand(parsed, allowlist, blocklist, {
      cwd: scope?.cwd,
      paths: { threadDir: scope?.paths?.threadDir },
    });
    if (shellGate?.decision === 'deny') {
      return shellGate;
    }
    const sshGate = await sshAskGate(sshHostOf(parsed.target), ports);
    if (sshGate !== undefined) {
      return sshGate;
    }
    return shellGate;
  };
  return [
    tool('terminal', {
      group: 'core',
      description:
        'Manage terminal sessions and background jobs of this org by action. action "spawn" starts a named terminal session (interactive shell, ssh, REPL) and returns { sessionId, name?, mode, status, outputFile?, reused?, error? }: it persists across calls, is listed by action "list", and is shared in the user sidebar; default mode is pty with the login shell (sources login rc files), pipes runs without a PTY; output streams as plain text to outputFile (readable while running); names are unique per org while the job exists, reusing a name fails with "session name already in use" unless sticky:true and the session is still running (then reused:true); an ssh target whose host is a registered Harnesys host name reuses that saved connection and its ControlMaster, a raw hostname opens an ad-hoc ssh connection; agent sessions report their exit into this thread when exit reporting is available. action "write" writes raw data to stdin of a session or background job (name or session id from the same organization) and returns { sessionId, ok, status?, error? }: in a user-shared PTY stdin is shared with the user, so prefer explicit well-formed input; 0x03 interrupts the foreground process and 0x04 signals EOF; unknown or cross-org sessions return ok:false with an error; finished jobs are not writable. action "read" reads output non-destructively and returns { sessionId, status, exitCode, output, since, nextSince, truncated, matched?, error? }: reading is shared and may interleave with the user typing; page with since set to the previous nextSince; unknown or cross-org sessions return status "missing" with an error; output is clipped to the tool-output budget with a marker naming the full output file (when present) and the since offset; optional until regex blocks up to timeout_ms (max 30s) until raw output since since matches, the session exits, or timeout, and includes echoed input and ANSI sequences (anchor to output-only text); repeated unchanged reads while running return poll_loop_denied. action "kill" kills a session or background job and returns { sessionId, status, ok }: ok:false with status "missing" means unknown or cross-org, killing an already finished job returns ok:false with its status; for a user-opened session this terminates the user shell, so prefer 0x03 via write when only the foreground command should stop. action "list" lists sessions and background jobs of this org including user-opened ones (origin "user") as { sessions: [{ sessionId, name?, title, status, mode, origin, target, createdAt }] }: the user can rename a session, so a name may come from them; repeated unchanged listings while a job is running return poll_loop_denied.',
      operations: ['process'],
      sideEffect: 'write',
      sideEffectFor: sideEffectForTerminal,
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...TERMINAL_ACTIONS],
            description:
              'spawn = start a session (needs command; optional name, mode, sticky, target); write = send raw data to stdin (needs session, data); read = read output (needs session; optional since, until, timeout_ms); kill = stop a session or background job (needs session); list = list org sessions and background jobs.',
          },
          session: {
            type: 'string',
            description:
              'Session name or id from action "list" (or a background job id), same organization; required for write, read and kill.',
          },
          sessionId: {
            type: 'string',
            description: 'Alias for session (same org-scoped name or id).',
          },
          jobId: {
            type: 'string',
            description: 'Alias for session (same org-scoped name or id).',
          },
          name: {
            type: 'string',
            description:
              'spawn only. Optional session name unique within the org; calls can address the session by this name or by session id. A running named session with sticky: true is reused instead of starting a duplicate.',
          },
          command: {
            type: 'string',
            description:
              'spawn only. Command to start (for example an interactive shell, ssh or REPL). In PTY mode it runs under the login shell; in pipes mode it runs as a shell command line.',
          },
          target: {
            ...TOOL_TARGET_SCHEMA,
            description:
              'spawn only. Where to start the session; default is the run process target. container targets do not support PTY sessions.',
          },
          mode: {
            type: 'string',
            enum: ['pty', 'pipes'],
            description: 'spawn only. Session process mode; default "pty" (interactive terminal).',
          },
          sticky: {
            type: 'boolean',
            description:
              'spawn only. Reuse an already running session with the same name and return reused: true instead of an error.',
          },
          data: {
            type: 'string',
            description: 'write only. Raw data to write to stdin.',
          },
          since: {
            type: 'integer',
            minimum: 0,
            description:
              'read only. Character offset from a previous nextSince; default 0 re-reads the retained buffer.',
          },
          until: {
            type: 'string',
            description:
              'read only. Regex tested against output since since; blocks until it matches, the session exits, or timeout_ms elapses. Matched text includes echoed input and ANSI sequences.',
          },
          timeout_ms: {
            type: 'integer',
            minimum: 0,
            maximum: READ_TIMEOUT_MAX_MS,
            description: `read only. Max wait for until in ms (0..${READ_TIMEOUT_MAX_MS}, default 0).`,
          },
        },
        required: ['action'],
      },
      gate: spawnGate,
      async execute(input, ctx) {
        const parsed = (input ?? {}) as TerminalInput;
        const action = parsed.action;
        if (!hasTerminalAction(action)) {
          return { error: invalidActionError(action) };
        }
        if (action === 'spawn') {
          return executeSpawn(ports, parsed, ctx);
        }
        if (action === 'write') {
          return runTerminalWrite(ports, parsed as TerminalWriteInput, ctx);
        }
        if (action === 'read') {
          return runTerminalRead(ports, parsed as TerminalReadInput, ctx);
        }
        if (action === 'kill') {
          return runTerminalKill(ports, parsed);
        }
        return runTerminalList(ports);
      },
    }),
    ...forwardTools(ports),
  ];
}
