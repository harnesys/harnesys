import { describe, expect, test } from 'bun:test';
import { buildSftpSshArgs } from './sftp-transport.argv.ts';

describe('buildSftpSshArgs', () => {
  test('includes strict child safety options, port, -s before --, destination, and sftp', () => {
    const argv = buildSftpSshArgs({
      controlPath: '/run/ssh/ctl.sock',
      destination: 'deploy@box.example.com',
      port: 2222,
    });
    expect(argv).toEqual([
      'ssh',
      '-S',
      '/run/ssh/ctl.sock',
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
      '-p',
      '2222',
      '-s',
      '--',
      'deploy@box.example.com',
      'sftp',
    ]);
  });

  test('omits -p when port is not provided while keeping safety options', () => {
    const argv = buildSftpSshArgs({
      controlPath: '/run/ssh/ctl.sock',
      destination: 'deploy@box.example.com',
    });
    expect(argv).not.toContain('-p');
    expect(argv).toContain('ControlMaster=no');
    expect(argv).toContain('ControlPersist=no');
    expect(argv).toContain('StrictHostKeyChecking=yes');
    expect(argv).toContain('UserKnownHostsFile=/dev/null');
    expect(argv.slice(-4)).toEqual(['-s', '--', 'deploy@box.example.com', 'sftp']);
  });
});
