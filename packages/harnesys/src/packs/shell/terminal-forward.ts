import { stat } from 'node:fs/promises';
import {
  combineGates,
  fileAccessGate,
  resolveFileTargetAsync,
} from '../../adapters/actions/file-guard.ts';
import {
  JOB_STARTUP_PROBE_MS,
  type JobStartupOutcome,
  probeJobStartup,
} from '../../application/process-jobs/job-wait.ts';
import {
  assertValidSshTarget,
  isValidSshHost,
  isValidSshUser,
  type RemoteCopyDirection,
  type RemoteCopyLocal,
  remoteCopyCommand,
  sshSocketPath,
} from '../../application/process-jobs/ssh-argv.ts';
import { defaultSshRuntimeDir } from '../../application/process-jobs/ssh-process-backend.ts';
import type { ProcessJobRecord } from '../../domain/process-job.ts';
import type { FileAction } from '../../ports/file-access.ts';
import type { ToolContext, ToolDefinition, ToolGate } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { watchJobExit } from './job-exit-watch.ts';
import { preparePortForward, startAgentJob } from './terminal-forward-jobs.ts';
import type { SshTargetResolver, TerminalSessionPorts } from './terminal-targets.ts';
import {
  describeTarget,
  SSH_TARGET_SCHEMA,
  sshAskGate,
  sshHostOf,
  type ToolTargetInput,
} from './terminal-targets.ts';
export interface TerminalForwardInput {
  mode: 'local' | 'remote' | 'dynamic';
  spec: string;
  target?: ToolTargetInput;
}
export interface TerminalCopyInput {
  direction: RemoteCopyDirection;
  local_path: string;
  remote_path: string;
  host: string;
  user?: string;
  port?: number;
}
export interface ForwardToolsOptions {
  startupProbeMs?: number;
}
function executionError(err: unknown): { error: string } {
  return { error: err instanceof Error ? err.message : String(err) };
}
function tailDetail(tail: string): string {
  return tail.length === 0 ? '' : `: ${tail}`;
}
function copyAction(direction: string): FileAction {
  return direction === 'push' ? 'read' : 'edit';
}
async function resolveCopyLocal(
  ctx: ToolContext,
  target: string,
  direction: RemoteCopyDirection,
): Promise<RemoteCopyLocal> {
  const canonical = await resolveFileTargetAsync(ctx, target, copyAction(direction), {});
  const stats = await stat(canonical).catch((error: unknown) => {
    const code = (error as { code?: string }).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return undefined;
    }
    throw error;
  });
  if (direction === 'push') {
    if (stats === undefined) {
      throw new Error(`local path not found: ${canonical}`);
    }
    if (stats.isFile()) {
      return { path: canonical, kind: 'file' };
    }
    if (stats.isDirectory()) {
      return { path: canonical, kind: 'directory' };
    }
    throw new Error(`local path is neither a file nor a directory: ${canonical}`);
  }
  if (stats === undefined) {
    return { path: canonical, kind: 'missing' };
  }
  if (stats.isDirectory()) {
    return { path: canonical, kind: 'directory' };
  }
  throw new Error(`remote_copy pull requires a directory target: ${canonical}`);
}
interface SshCopyTarget {
  kind: 'ssh';
  host: string;
  user?: string;
  port?: number;
  controlPath?: string;
}
function copyTarget(input: TerminalCopyInput): SshCopyTarget {
  return {
    kind: 'ssh',
    host: input.host,
    ...(input.user === undefined ? {} : { user: input.user }),
    ...(input.port === undefined ? {} : { port: input.port }),
  };
}
async function copyTargetOf(
  input: TerminalCopyInput,
  resolveSshTarget: SshTargetResolver | undefined,
): Promise<SshCopyTarget> {
  const resolved = await resolveSshTarget?.(input.host.trim());
  if (resolved === undefined) {
    return copyTarget(input);
  }
  return {
    kind: 'ssh',
    host: resolved.host,
    ...(resolved.user === undefined ? {} : { user: resolved.user }),
    ...(resolved.port === undefined ? {} : { port: resolved.port }),
    controlPath: resolved.controlPath,
  };
}
function copyOutcome(
  direction: RemoteCopyDirection,
  target: SshCopyTarget,
  local: RemoteCopyLocal,
  record: ProcessJobRecord,
  startup: JobStartupOutcome,
): object {
  const outputFile = record.outputFile === undefined ? {} : { outputFile: record.outputFile };
  if (startup.status === 'exited' && startup.exitCode === 0) {
    return {
      sessionId: record.id,
      status: 'completed' as const,
      exitCode: 0,
      tail: startup.tail,
      ...outputFile,
    };
  }
  const preposition = direction === 'push' ? 'to' : 'from';
  return {
    sessionId: record.id,
    status: 'failed' as const,
    exitCode: startup.exitCode,
    tail: startup.tail,
    ...outputFile,
    error: `remote_copy ${direction} of ${local.path} ${preposition} ${describeTarget(target)} exited with code ${String(startup.exitCode)}${tailDetail(startup.tail)}`,
  };
}
async function prepareRemoteCopy(
  parsed: TerminalCopyInput,
  ctx: ToolContext,
  ports: TerminalSessionPorts,
): Promise<{ target: SshCopyTarget; local: RemoteCopyLocal; command: string } | { error: string }> {
  if (parsed.direction !== 'push' && parsed.direction !== 'pull') {
    return { error: 'direction must be push or pull' };
  }
  if (parsed.remote_path.trim().length === 0) {
    return { error: 'remote_path must not be empty' };
  }
  try {
    const target = await copyTargetOf(parsed, ports.resolveSshTarget);
    assertValidSshTarget(target);
    const local = await resolveCopyLocal(ctx, parsed.local_path, parsed.direction);
    const command = remoteCopyCommand({
      target,
      socketPath: target.controlPath ?? sshSocketPath(defaultSshRuntimeDir(), target),
      direction: parsed.direction,
      local,
      remotePath: parsed.remote_path,
    });
    return { target, local, command };
  } catch (err) {
    return executionError(err);
  }
}
export function forwardTools(
  ports: TerminalSessionPorts,
  options: ForwardToolsOptions = {},
): ToolDefinition[] {
  const copyAskGate: ToolGate = async (input) => {
    const parsed = input as Partial<TerminalCopyInput>;
    if (
      parsed.user !== undefined &&
      (typeof parsed.user !== 'string' || !isValidSshUser(parsed.user))
    ) {
      return { decision: 'deny', reason: `invalid ssh user: ${String(parsed.user)}` };
    }
    const host = parsed.host;
    if (typeof host === 'string' && host !== '') {
      const approved = await ports.sshHostApproved?.(host);
      if (approved) {
        return undefined;
      }
      if (!isValidSshHost(host.trim())) {
        return { decision: 'deny', reason: `invalid ssh host: ${host}` };
      }
      return { decision: 'ask' as const };
    }
    return sshAskGate(undefined, ports);
  };
  const copyLocalPath = (input: unknown): string => (input as TerminalCopyInput).local_path;
  const copyFileGate: ToolGate = (input, ctx) =>
    fileAccessGate(copyAction((input as TerminalCopyInput).direction), copyLocalPath)(input, ctx);
  const copyGate = combineGates([copyFileGate, copyAskGate]);
  const probeMs = () => options.startupProbeMs ?? JOB_STARTUP_PROBE_MS;
  return [
    tool('port_forward', {
      group: 'core',
      description:
        'Open an SSH port forward as a background job against an ssh target (kind "ssh" with host; there is no local or container forwarding mode). mode local (-L), remote (-R) or dynamic (-D); spec is an ssh forward spec like "18080:localhost:80". While the tunnel stays up it returns { sessionId, status:"running", spec, outputFile? }; if ssh exits within roughly the first 2 seconds (bad host, auth failure, connect refused) it returns { sessionId, status:"failed", exitCode, tail, outputFile?, error }. Full output streams to outputFile; when exit reporting is available, the job reports its exit into this thread.',
      operations: ['process'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            enum: ['local', 'remote', 'dynamic'],
            description: 'Forward direction: local (-L), remote (-R) or dynamic SOCKS (-D).',
          },
          spec: {
            type: 'string',
            description: 'SSH forward specification, for example "18080:localhost:80".',
          },
          target: SSH_TARGET_SCHEMA,
        },
        required: ['mode', 'spec', 'target'],
      },
      gate: (input) => sshAskGate(sshHostOf((input as TerminalForwardInput).target), ports),
      async execute(input, ctx) {
        const parsed = input as TerminalForwardInput;
        const prepared = await preparePortForward(parsed, ports);
        if ('error' in prepared) {
          return { error: prepared.error };
        }
        const record = startAgentJob(ports, ctx, {
          command: prepared.command,
          title: `port-forward ${parsed.mode} ${parsed.spec}`,
        });
        const startup = await probeJobStartup(ports.jobs, record, probeMs(), ctx.signal);
        if (startup === null) {
          watchJobExit(ports.jobs, ports.reportJobExit, record.id);
          return {
            sessionId: record.id,
            status: record.status,
            spec: parsed.spec,
            ...(record.outputFile === undefined ? {} : { outputFile: record.outputFile }),
          };
        }
        return {
          sessionId: record.id,
          status: 'failed' as const,
          exitCode: startup.exitCode,
          tail: startup.tail,
          spec: parsed.spec,
          ...(record.outputFile === undefined ? {} : { outputFile: record.outputFile }),
          error: `port_forward to ${describeTarget(prepared.target)} exited with code ${String(startup.exitCode)} before the tunnel came up${tailDetail(startup.tail)}`,
        };
      },
    }),
    tool('remote_copy', {
      group: 'core',
      description:
        'Copy files over SSH via a tar pipe, running as a background job. local_path resolves relative to the run workdir and must stay inside the allowed file roots. push: a file lands at remote_path/<basename>, a directory sends its contents into remote_path. pull: remote_path (a remote directory) is extracted into local_path, creating the local directory when missing. A job that finishes within roughly the first 2 seconds returns { sessionId, status:"completed"|"failed", exitCode, tail, outputFile?, error? }; while still running it returns { sessionId, status:"running", outputFile? } and, when exit reporting is available, reports its exit into this thread.',
      operations: ['process'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          direction: {
            type: 'string',
            enum: ['push', 'pull'],
            description: 'push = local to remote; pull = remote to local.',
          },
          local_path: {
            type: 'string',
            description:
              'Local path relative to the run workdir (or absolute inside allowed roots). push accepts a file or directory; pull requires a directory target or a missing path to create.',
          },
          remote_path: {
            type: 'string',
            description:
              'Path on the remote host: destination directory for push, source directory for pull.',
          },
          host: {
            type: 'string',
            description:
              'Registered Harnesys host name (preferred; reuses the saved connection and its ControlMaster) or a raw hostname/IP for an ad-hoc ssh connection.',
          },
          user: {
            type: 'string',
            description: 'SSH username for an ad-hoc host; ignored for a registered host.',
          },
          port: {
            type: 'integer',
            description: 'SSH port for an ad-hoc host; ignored for a registered host.',
          },
        },
        required: ['direction', 'local_path', 'remote_path', 'host'],
      },
      gate: copyGate,
      pathTargets: [copyLocalPath],
      async execute(input, ctx) {
        const parsed = input as TerminalCopyInput;
        const prepared = await prepareRemoteCopy(parsed, ctx, ports);
        if ('error' in prepared) {
          return { error: prepared.error };
        }
        const record = startAgentJob(ports, ctx, {
          command: prepared.command,
          title: `remote_copy ${parsed.direction} ${prepared.local.path}`,
        });
        const startup = await probeJobStartup(ports.jobs, record, probeMs(), ctx.signal);
        if (startup === null) {
          watchJobExit(ports.jobs, ports.reportJobExit, record.id);
          return {
            sessionId: record.id,
            status: record.status,
            ...(record.outputFile === undefined ? {} : { outputFile: record.outputFile }),
          };
        }
        return copyOutcome(parsed.direction, prepared.target, prepared.local, record, startup);
      },
    }),
  ];
}
