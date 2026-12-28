import { expect, test } from 'bun:test';
import type { ProcessJobTarget } from '../../domain/process-job.ts';
import { shell } from '../../packs/shell/shell.ts';
import { dockerProcessArgs } from './docker-process-backend.ts';
import type { ProcessSpawnBackend } from './process-job-backend.ts';
import { commandShell, shouldDetachProcessGroup } from './process-job-backend.ts';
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

test('shell description and schema stay compact while interpolating the configured contract', () => {
  const def = shell(
    { timeout: 45000 },
    { jobs: createProcessJobRegistry(), reportJobExit: () => {} },
  );
  expect(def.description).toContain('default 45000 ms');
  expect(def.description).toContain('max 600000');
  expect(def.description).toContain('Background jobs report exit with an output tail');
  expect(def.description).toContain('organization Toolchain Shell');
  expect(def.description).toContain('action kill sends no exit report');
  expect(def.description).toContain('check $0/version');
  expect(def.description).toContain('Windows uses PowerShell');
  expect(def.description).not.toContain('macOS');
  expect(def.description).toContain('job_id');
  expect(def.description).toContain('Limit output inside commands');
  expect(def.description).toContain('outputFile');
  expect(def.description).toContain('fresh non-interactive shell');
  expect(def.description).toContain('no set -e by default');
  expect(def.description).toContain('becomes exitCode');
  expect(def.description).toContain('share one tool-output budget');
  expect(def.description).toContain('Provide exactly one of command or job_id + action');
  expect(def.description).toContain('serialized result');
  expect(def.description).toContain('Output streams as plain text');
  expect(def.description).toContain('references/shell.md');
  expect(def.description.length).toBeLessThanOrEqual(2400);
  for (const forbidden of ['terminal_', 'read_file', 'grep', 'glob']) {
    expect(def.description).not.toContain(forbidden);
  }
  const schema = def.input;
  const properties = schema.properties ?? {};
  expect(JSON.stringify(schema).length).toBeLessThanOrEqual(2100);
  expect(Object.keys(properties)).toEqual([
    'command',
    'job_id',
    'action',
    'data',
    'timeout_ms',
    'run_in_background',
    'open_in_terminal',
    'target',
  ]);
  expect((properties.action as { enum?: string[] }).enum).toEqual(['kill', 'write']);
  expect(properties.timeout_ms?.minimum).toBe(1);
  const timeout = properties.timeout_ms?.description as string;
  expect(timeout).toContain('default 45000');
  expect(timeout).toContain('moves to a background job');
  expect(properties.open_in_terminal?.description).toContain('login rc files');
  expect(properties.job_id?.description).toContain('organization');
  expect(properties.run_in_background?.description).toContain('timeout_ms does not apply');
  const target = properties.target as {
    required?: string[];
    properties?: Record<string, { enum?: string[] }>;
  };
  expect(target.required).toEqual(['kind']);
  expect(target.properties?.kind?.enum).toEqual(['host', 'container', 'ssh']);
  expect(properties.target?.description).toContain('kind "host"');
  const bare = shell();
  expect(bare.description).not.toContain('report exit');
  expect(bare.description).toContain('on timeout it is killed');
  expect(bare.description).not.toContain('background {jobId');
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

test('process groups are not detached on Windows', () => {
  expect(shouldDetachProcessGroup('win32')).toBe(false);
  expect(shouldDetachProcessGroup('darwin')).toBe(true);
  expect(shouldDetachProcessGroup('linux')).toBe(true);
});

test('commandShell uses SHELL from the run environment before bash on PATH', () => {
  if (process.platform === 'win32') {
    return;
  }
  const shell = commandShell({ SHELL: '/bin/sh', PATH: '/nonexistent-dir' });
  expect(shell).toBe('/bin/sh');
});
