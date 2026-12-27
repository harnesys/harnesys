import { posix } from 'node:path';
import type { HostJobRunControl } from '../../../application/hosts/host-job-runner.ts';
import type { HostConnectionRecord } from '../../../domain/host/host-connection-repository.port.ts';
import type { HostExecPort } from '../../../domain/host/host-exec.port.ts';
import { WORKER_SERVER_PORT } from '../../../domain/host/provision-plan.ts';
import { hostDataHome, type ServiceUnit, serviceUnit } from '../../../domain/host/service-units.ts';
import { HostStepError, runStepCommand } from './provision-exec.ts';

export const SERVICE_COMMAND_TIMEOUT_MS = 120_000;

export function fleetEnv(home: string): Record<string, string> {
  return {
    HARNESYS_HOME: hostDataHome(home),
    SERVER_HOST: '127.0.0.1',
    SERVER_PORT: String(WORKER_SERVER_PORT),
  };
}

export function unitFor(connection: HostConnectionRecord, home: string): ServiceUnit | null {
  if (connection.fleet === null) {
    return null;
  }
  return serviceUnit({
    manager: connection.fleet.serviceManager,
    prefix: connection.fleet.installPrefix,
    home,
    env: fleetEnv(home),
    sudo: false,
  });
}

export function configureScript(envFile: string, env: Record<string, string>): string {
  const dataHome = posix.dirname(envFile);
  const lines = Object.entries(env).map(([key, value]) => `${key}=${shellQuote(value)}`);
  return [
    'umask 077',
    `mkdir -p ${shellQuote(dataHome)}`,
    `cat > ${shellQuote(envFile)} <<'HARNESYS_ENV'`,
    ...lines,
    'HARNESYS_ENV',
    `chmod 600 ${shellQuote(envFile)}`,
  ].join('\n');
}

export function binariesScript(prefix: string): string {
  const safe = assertSafePrefix(prefix);
  return [
    `rm -f ${shellQuote(posix.join(safe, 'harnesys'))}`,
    `rm -f ${shellQuote(posix.join(safe, 'harnesys-host'))}`,
    `rm -f ${shellQuote(posix.join(safe, 'harnesys-web'))}`,
    `rm -rf ${shellQuote(posix.join(safe, 'assets'))}`,
    `rm -rf ${shellQuote(posix.join(safe, 'web'))}`,
  ].join('\n');
}

export function dataHomeScript(home: string): string {
  return `rm -rf ${shellQuote(hostDataHome(home))}`;
}

export function prefixFor(connection: HostConnectionRecord, home: string): string {
  return connection.fleet?.installPrefix ?? posix.join(home, '.local', 'bin');
}

export interface RunServiceScriptInput {
  orgId: string;
  hostId: string;
  stepId: string;
  label: string;
  control: HostJobRunControl;
  exec: HostExecPort;
  script: string;
  allowSudoRetry: boolean;
}

export async function runServiceScript(input: RunServiceScriptInput): Promise<void> {
  try {
    await runStepCommand({
      orgId: input.orgId,
      hostId: input.hostId,
      stepId: input.stepId,
      label: input.label,
      control: input.control,
      exec: input.exec,
      command: { script: input.script, timeoutMs: SERVICE_COMMAND_TIMEOUT_MS },
    });
    return;
  } catch (error) {
    if (!(error instanceof HostStepError) || !input.allowSudoRetry) {
      throw error;
    }
  }
  await runStepCommand({
    orgId: input.orgId,
    hostId: input.hostId,
    stepId: input.stepId,
    label: input.label,
    control: input.control,
    exec: input.exec,
    command: {
      argv: ['sudo', '-n', '/bin/sh', '-s'],
      stdin: input.script,
      timeoutMs: SERVICE_COMMAND_TIMEOUT_MS,
    },
  });
}

function assertSafePrefix(prefix: string): string {
  if (!prefix.startsWith('/') || prefix === '/' || prefix.split('/').includes('..')) {
    throw new HostStepError('binaries', `Refusing to remove files from an unsafe path: ${prefix}`);
  }
  return prefix;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}
