import type { SftpTransportOptions } from './sftp-transport.types.ts';

export function buildSftpSshArgs(options: SftpTransportOptions): string[] {
  return [
    'ssh',
    '-S',
    options.controlPath,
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
    ...(options.port === undefined ? [] : ['-p', String(options.port)]),
    '-s',
    '--',
    options.destination,
    'sftp',
  ];
}
