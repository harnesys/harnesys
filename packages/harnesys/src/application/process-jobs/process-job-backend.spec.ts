import { expect, test } from 'bun:test';
import type { ProcessJobTarget } from '../../domain/process-job.ts';
import { shell } from '../../packs/shell/shell.ts';
import { dockerProcessArgs } from './docker-process-backend.ts';
import type { ProcessSpawnBackend } from './process-job-backend.ts';
import { commandShell } from './process-job-backend.ts';
import { createProcessJobRegistry } from './process-job-registry.ts';

test('dockerProcessArgs builds exec argv with user and pidfile shim', () => {
  const argv = dockerProcessArgs({
    containerId: 'c1',
    cwd: '/src/a',
    command: 'ls -la',
    uid: 501,
    gid: 20,
    jobId: 'j1',
  });
  expect(argv.some((v) => v === '--user')).toBe(true);
  expect(argv.join(' ')).toContain('/tmp/.harness-jobs/j1.pid');
  expect(argv).toContain('c1');
  const userAt = argv.indexOf('--user');
  expect(argv[userAt + 1]).toBe('501:20');
});

test('registry routes start and kill through backend for container target', () => {
  const target: ProcessJobTarget = {
    kind: 'container',
    containerId: 'c1',
    orgId: 'o1',
    workspaceKey: 'w1',
  };
  const killed: string[] = [];
  let captured: ProcessJobTarget | undefined;
  const backend: ProcessSpawnBackend = {
    start(input) {
      captured = input.record.target;
      return Bun.spawn(['true'], { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' });
    },
    kill(record) {
      killed.push(record.id);
    },
  };
  const registry = createProcessJobRegistry(() => backend);
  const record = registry.start({
    cwd: '/tmp/harness-jobs-spec',
    command: 'echo hi',
    mode: 'pipes',
    process: target,
  });
  expect(captured).toEqual(target);
  expect(record.target).toEqual(target);
  expect(registry.kill(record.id)).toBe(true);
  expect(killed).toEqual([record.id]);
  expect(registry.kill(record.id)).toBe(false);
});

test('shell description interpolates the configured timeout default and conditional reporting', () => {
  const def = shell(
    { timeout: 45000 },
    { jobs: createProcessJobRegistry(), reportJobExit: () => {} },
  );
  expect(def.description).toContain('default 45000 ms');
  expect(def.description).toContain('max 600000');
  expect(def.description).toContain('report their exit, with an output tail');
  expect(def.description).toContain('organization Toolchain Shell');
  expect(def.description).toContain('Stopping a job with action kill does not send an exit report');
  expect(def.description).toContain('check $0 and its version');
  expect(def.description).toContain('on Windows');
  expect(def.description).not.toContain('macOS');
  expect(def.description).toContain('job_id');
  expect(def.description).toContain('Limit output inside commands');
  expect(def.description).toContain('outputFile');
  expect(def.description).toContain('fresh non-interactive shell');
  expect(def.description).toContain('no set -e by default');
  expect(def.description).toContain("only the shell's own built-in aliases remain");
  expect(def.description).toContain('becomes the last command');
  expect(def.description).toContain('relative ordering between the two streams is not guaranteed');
  expect(def.description).toContain('sharing one tool-output budget');
  expect(def.description).toContain('Provide exactly one of command or job_id + action');
  expect(def.description).toContain('serialized tool result');
  expect(def.description).toContain('Output streams as plain text');
  for (const forbidden of ['terminal_read', 'terminal_kill', 'read_file', 'grep', 'glob']) {
    expect(def.description).not.toContain(forbidden);
  }
  const timeout = def.input.properties?.timeout_ms?.description as string;
  expect(timeout).toContain('default 45000');
  expect(def.input.properties?.open_in_terminal?.description).toContain('login rc files');
  expect(def.input.properties?.job_id?.description).toContain('organization');
  const bare = shell();
  expect(bare.description).not.toContain('reports its exit');
});

test('shell pack rejects open_in_terminal in container mode', async () => {
  const def = shell();
  const result = (await def.execute(
    { command: 'ls', open_in_terminal: true },
    {
      cwd: '/tmp/harness-jobs-spec',
      paths: { allow: [] },
      process: { kind: 'container', containerId: 'c1', orgId: 'o1', workspaceKey: 'w1' },
    },
  )) as { jobId: string; error: string };
  expect(result.jobId).toBe('');
  expect(result.error).toBe(
    'container mode does not support open_in_terminal (host profile required)',
  );
});

test('commandShell uses SHELL from the run environment before bash on PATH', () => {
  if (process.platform === 'win32') {
    return;
  }
  const shell = commandShell({ SHELL: '/bin/sh', PATH: '/nonexistent-dir' });
  expect(shell).toBe('/bin/sh');
});
