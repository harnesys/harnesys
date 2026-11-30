import { describe, expect, test } from 'bun:test';
import {
  argvToShellCommand,
  execArgs,
  masterArgs,
  portForwardArgs,
  ptyExecArgs,
  remoteCommandLine,
  remoteCopyCommand,
  remoteKillArgs,
  remoteScriptArg,
  sshDestination,
  sshSocketPath,
  UnknownPortForwardModeError,
} from './ssh-argv.ts';

describe('ssh argv builders', () => {
  const target = { host: 'box.example.com', user: 'deploy' };
  const sock = sshSocketPath('/run/ssh', target);

  test('socket path is deterministic per destination', () => {
    const again = sshSocketPath('/run/ssh', { host: 'box.example.com', user: 'deploy' });
    const other = sshSocketPath('/run/ssh', { host: 'other.example.com' });
    expect(again).toBe(sock);
    expect(other).not.toBe(sock);
    expect(sock.endsWith('.sock')).toBe(true);
  });

  test('destination composes user@host', () => {
    expect(sshDestination(target)).toBe('deploy@box.example.com');
    expect(sshDestination({ host: 'h' })).toBe('h');
  });

  test('master uses control socket with safe defaults', () => {
    const argv = masterArgs({ ...target, port: 2200 }, sock);
    expect(argv.slice(0, 4)).toEqual(['ssh', '-MNf', '-S', sock]);
    expect(argv).toContain('ControlPersist=600');
    expect(argv).toContain('BatchMode=yes');
    expect(argv).toContain('StrictHostKeyChecking=accept-new');
    expect(argv).toContain('2200');
    expect(argv.at(-1)).toBe('deploy@box.example.com');
  });

  test('exec writes pid file and escapes command', () => {
    const argv = execArgs({
      target,
      socketPath: sock,
      command: `echo 'hi'`,
      jobId: 'job-1',
      env: { FOO: 'bar baz' },
    });
    const script = argv.at(-1) as string;
    expect(script.startsWith('/bin/sh -c ')).toBe(true);
    expect(script).toContain('mkdir -p /tmp/.harness-jobs');
    expect(script).toContain('/tmp/.harness-jobs/job-1.pid');
    expect(script).toContain('env FOO=');
    expect(script).toContain('exec ');
    expect(script).toContain(`'\\''`);
    expect(argv).not.toContain('--');
    expect(argv.at(-2)).toBe('deploy@box.example.com');
  });

  test('remote command runs through sh -c instead of exec-ing the whole string', () => {
    expect(remoteCommandLine('echo one two', { A: 'b c' })).toBe(
      `env A='b c' /bin/sh -c 'echo one two'`,
    );
    expect(remoteCommandLine('pwd')).toBe(`/bin/sh -c 'pwd'`);
  });

  test('remote script is one shell-quoted argument so ssh cannot split it', () => {
    const arg = remoteScriptArg(`printf '%s\\n' "it's a b"`);
    expect(arg.startsWith(`/bin/sh -c '`)).toBe(true);
    expect(Bun.spawnSync(['sh', '-c', arg]).stdout.toString()).toBe("it's a b\n");
  });

  test('pty with empty command falls back to remote login shell', () => {
    const argv = ptyExecArgs({ target, socketPath: sock, command: '' });
    expect(argv).toEqual([
      'ssh',
      '-tt',
      '-S',
      sock,
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=accept-new',
      'deploy@box.example.com',
    ]);
    const withCommand = ptyExecArgs({ target, socketPath: sock, command: 'htop' });
    expect((withCommand.at(-1) as string).startsWith('/bin/sh -c ')).toBe(true);
  });

  test('remote kill targets pid file process group', () => {
    const argv = remoteKillArgs({ target, socketPath: sock, jobId: 'job-9' });
    const script = argv.at(-1) as string;
    expect(script).toContain('kill -KILL -"$(cat /tmp/.harness-jobs/job-9.pid)"');
  });

  test('remote copy pushes a directory as tar -C dir -cf - .', () => {
    const push = remoteCopyCommand({
      target,
      socketPath: sock,
      direction: 'push',
      local: { path: '/tmp/src', kind: 'directory' },
      remotePath: '/srv/app',
    });
    expect(push).toContain(`tar -C '/tmp/src' -cf - .`);
    expect(push).toContain(`-C '\\''/srv/app'\\'''`);
  });

  test('remote copy pushes a single file as tar -C dir -cf - base', () => {
    const push = remoteCopyCommand({
      target,
      socketPath: sock,
      direction: 'push',
      local: { path: '/tmp/scratch/a.txt', kind: 'file' },
      remotePath: '/srv/app',
    });
    expect(push.startsWith(`tar -C '/tmp/scratch' -cf - 'a.txt' |`)).toBe(true);
    expect(push).not.toContain(`-cf - .`);
  });

  test('remote copy pushes nothing from a missing local path', () => {
    expect(() =>
      remoteCopyCommand({
        target,
        socketPath: sock,
        direction: 'push',
        local: { path: '/tmp/gone', kind: 'missing' },
        remotePath: '/srv/app',
      }),
    ).toThrow(/requires an existing local path/);
  });

  test('remote copy pulls into an existing directory without mkdir', () => {
    const pull = remoteCopyCommand({
      target,
      socketPath: sock,
      direction: 'pull',
      local: { path: '/tmp/dst', kind: 'directory' },
      remotePath: '/srv/app',
    });
    expect(pull.startsWith('ssh -S ')).toBe(true);
    expect(pull).toContain(`tar -C '/tmp/dst' -xf -`);
    expect(pull).not.toContain('mkdir');
  });

  test('remote copy pull into a missing directory prepends mkdir -p', () => {
    const pull = remoteCopyCommand({
      target,
      socketPath: sock,
      direction: 'pull',
      local: { path: '/tmp/dst', kind: 'missing' },
      remotePath: '/srv/app',
    });
    expect(pull.startsWith(`mkdir -p '/tmp/dst' && ssh -S `)).toBe(true);
    expect(pull).toContain(`tar -C '/tmp/dst' -xf -`);
  });

  test('remote copy pull rejects a file target', () => {
    expect(() =>
      remoteCopyCommand({
        target,
        socketPath: sock,
        direction: 'pull',
        local: { path: '/tmp/file.txt', kind: 'file' },
        remotePath: '/srv/app',
      }),
    ).toThrow(/requires a directory target/);
  });

  test('port forward picks the right flag and never runs a command', () => {
    expect(
      portForwardArgs({ target, socketPath: sock, spec: '8080:localhost:80', mode: 'local' }),
    ).toContain('-L');
    expect(portForwardArgs({ target, socketPath: sock, spec: '9090', mode: 'remote' })).toContain(
      '-R',
    );
    expect(portForwardArgs({ target, socketPath: sock, spec: '1080', mode: 'dynamic' })).toContain(
      '-D',
    );
    expect(portForwardArgs({ target, socketPath: sock, spec: 'x', mode: 'local' })).toContain('-N');
  });

  test('port forward rejects an unknown mode with a named error and no undefined leak', () => {
    let thrown: unknown;
    try {
      portForwardArgs({ target, socketPath: sock, spec: '18080:localhost:80', mode: '-L' });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(UnknownPortForwardModeError);
    const error = thrown as UnknownPortForwardModeError;
    expect(error.name).toBe('UnknownPortForwardModeError');
    expect(error.message).toContain('-L');
    expect(error.message).toContain('local, remote, dynamic');
    expect(() =>
      portForwardArgs({ target, socketPath: sock, spec: 'x', mode: 'toString' }),
    ).toThrow(UnknownPortForwardModeError);
  });

  test('argvToShellCommand single-quotes every part', () => {
    expect(argvToShellCommand(['ssh', '-L', 'a b'])).toBe(`'ssh' '-L' 'a b'`);
    expect(argvToShellCommand([`it's`])).toBe(`'it'\\''s'`);
  });
});
