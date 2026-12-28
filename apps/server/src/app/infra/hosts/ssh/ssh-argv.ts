import type { SshTransport } from '@harnesys/contracts';

export interface SshDestination {
  host: string;
  port: number;
  username: string;
  proxyJump?: string;
  keepAliveSec: number;
}

export type SshAuthMaterial =
  | { method: 'agent' }
  | { method: 'key'; keyPath: string; askpassPath?: string }
  | { method: 'password'; askpassPath: string };

export interface SshTunnelSpec {
  tunnelPort: number;
  relayPort: number;
}

export interface SshMasterArgsInput {
  controlPath: string;
  knownHostsPath: string;
  destination: SshDestination;
  auth: SshAuthMaterial;
  tunnel?: SshTunnelSpec;
}

const CONNECT_TIMEOUT_SEC = 10;
const SERVER_ALIVE_COUNT_MAX = 3;
const CONTROL_PERSIST = '600';
const TUNNEL_CONTROL_PERSIST = 'yes';
const TUNNEL_BIND = '127.0.0.1';

export function sshDestination(destination: SshDestination): string {
  return `${destination.username}@${destination.host}`;
}

export function toSshDestination(transport: SshTransport): SshDestination {
  return {
    host: transport.host,
    port: transport.port,
    username: transport.username,
    proxyJump: transport.proxyJump,
    keepAliveSec: transport.keepAliveSec,
  };
}

export const CHILD_SSH_SAFETY_OPTS = [
  '-o',
  'ControlMaster=no',
  '-o',
  'ControlPersist=no',
  '-o',
  'BatchMode=yes',
  '-o',
  'StrictHostKeyChecking=yes',
  '-o',
  'UserKnownHostsFile=/dev/null',
] as const;

export function credentialArgs(auth: SshAuthMaterial): string[] {
  if (auth.method === 'agent') {
    return ['-o', 'BatchMode=yes'];
  }
  if (auth.method === 'key') {
    if (auth.askpassPath !== undefined) {
      return [
        '-i',
        auth.keyPath,
        '-o',
        'IdentitiesOnly=yes',
        '-o',
        'BatchMode=no',
        '-o',
        'PreferredAuthentications=publickey',
        '-o',
        'PasswordAuthentication=no',
        '-o',
        'KbdInteractiveAuthentication=no',
      ];
    }
    return ['-i', auth.keyPath, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes'];
  }
  return [
    '-o',
    'BatchMode=no',
    '-o',
    'PreferredAuthentications=password',
    '-o',
    'PubkeyAuthentication=no',
    '-o',
    'NumberOfPasswordPrompts=1',
  ];
}

function connectionOptionArgs(destination: SshDestination, knownHostsPath: string): string[] {
  return [
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    `UserKnownHostsFile=${knownHostsPath}`,
    '-o',
    'GlobalKnownHostsFile=/dev/null',
    '-o',
    `ConnectTimeout=${CONNECT_TIMEOUT_SEC}`,
    '-o',
    `ServerAliveInterval=${destination.keepAliveSec}`,
    '-o',
    `ServerAliveCountMax=${SERVER_ALIVE_COUNT_MAX}`,
    ...(destination.proxyJump === undefined ? [] : ['-J', destination.proxyJump]),
    '-p',
    String(destination.port),
  ];
}

function tunnelArgs(tunnel: SshTunnelSpec | undefined): string[] {
  if (tunnel === undefined) {
    return ['-o', `ControlPersist=${CONTROL_PERSIST}`];
  }
  return [
    '-o',
    `ControlPersist=${TUNNEL_CONTROL_PERSIST}`,
    '-o',
    'ExitOnForwardFailure=yes',
    '-R',
    `${TUNNEL_BIND}:${tunnel.tunnelPort}:${TUNNEL_BIND}:${tunnel.relayPort}`,
  ];
}

export function masterArgs(input: SshMasterArgsInput): string[] {
  return [
    'ssh',
    '-MNf',
    '-S',
    input.controlPath,
    ...tunnelArgs(input.tunnel),
    ...connectionOptionArgs(input.destination, input.knownHostsPath),
    ...credentialArgs(input.auth),
    '--',
    sshDestination(input.destination),
  ];
}

export function masterControlArgs(
  controlPath: string,
  destination: SshDestination,
  command: 'check' | 'exit',
): string[] {
  return [
    'ssh',
    '-S',
    controlPath,
    '-O',
    command,
    '-p',
    String(destination.port),
    '--',
    sshDestination(destination),
  ];
}

export function masterExecPrefix(controlPath: string, destination: SshDestination): string[] {
  return [
    'ssh',
    '-S',
    controlPath,
    ...CHILD_SSH_SAFETY_OPTS,
    '-p',
    String(destination.port),
    '--',
    sshDestination(destination),
  ];
}

export function masterScriptArgs(controlPath: string, destination: SshDestination): string[] {
  return [...masterExecPrefix(controlPath, destination), '/bin/sh', '-s'];
}
