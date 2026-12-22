import {
  argvToShellCommand,
  portForwardArgs,
  sshSocketPath,
} from '../../application/process-jobs/ssh-argv.ts';
import { defaultSshRuntimeDir } from '../../application/process-jobs/ssh-process-backend.ts';
import type { ProcessJobRecord, SshProcessJobTarget } from '../../domain/process-job.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { jobOutputDir } from './shell-output.ts';
import type { TerminalSessionPorts, ToolTargetInput } from './terminal-targets.ts';
import { tryResolveRegistryTarget } from './terminal-targets.ts';

export function startAgentJob(
  ports: TerminalSessionPorts,
  ctx: ToolContext,
  args: { command: string; title: string },
): ProcessJobRecord {
  const orgId = ports.resolveOrgId?.();
  const record = ports.jobs.start({
    cwd: ctx.cwd,
    command: args.command,
    mode: 'pipes',
    title: args.title,
    env: ctx.env,
    outputDir: jobOutputDir(ctx),
    ...(orgId === undefined ? {} : { orgId }),
    ...(ctx.threadId === undefined ? {} : { threadId: ctx.threadId }),
    ...(ctx.agentId === undefined ? {} : { agentId: ctx.agentId }),
    origin: 'agent',
    ...(ports.reportJobExit === undefined ? {} : { notifyOnExit: true }),
    process: { kind: 'host' },
  });
  ports.onSessionSpawned?.(record);
  return record;
}

export interface PortForwardSetupInput {
  mode: string;
  spec: string;
  target?: ToolTargetInput;
}

export async function preparePortForward(
  parsed: PortForwardSetupInput,
  ports: TerminalSessionPorts,
): Promise<{ target: SshProcessJobTarget; command: string } | { error: string }> {
  const { target, error } = await tryResolveRegistryTarget(parsed.target, ports.resolveSshTarget);
  if (error !== undefined) {
    return { error };
  }
  if (target?.kind !== 'ssh') {
    return { error: 'port_forward requires an ssh target' };
  }
  if (parsed.spec.trim().length === 0) {
    return { error: 'port_forward spec must not be empty' };
  }
  try {
    const command = argvToShellCommand(
      portForwardArgs({
        target,
        socketPath: target.controlPath ?? sshSocketPath(defaultSshRuntimeDir(), target),
        spec: parsed.spec,
        mode: parsed.mode,
      }),
    );
    return { target, command };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
