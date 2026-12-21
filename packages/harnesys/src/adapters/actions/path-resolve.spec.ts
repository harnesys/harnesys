import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  displayPath,
  resolveAllowedPath,
  resolveAllowedPathAsync,
  resolveWorkdirPath,
  resolveWorkdirPathAsync,
} from './path-resolve.ts';

describe('resolveWorkdirPath', () => {
  let home: string;
  let cwd: string;
  let outside: string;

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-pathroots-')));
    cwd = join(home, 'sandbox');
    outside = join(home, 'outside');
    mkdirSync(cwd, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(cwd, 'note.txt'), 'x');
    writeFileSync(join(outside, 'secret.txt'), 'secret');
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  test('resolves targets inside the workdir', () => {
    expect(resolveWorkdirPath(cwd, 'note.txt')).toBe(join(cwd, 'note.txt'));
    expect(resolveWorkdirPath(cwd, join(cwd, 'note.txt'))).toBe(join(cwd, 'note.txt'));
  });

  test('rejects targets outside the workdir', () => {
    expect(() => resolveWorkdirPath(cwd, join(outside, 'secret.txt'))).toThrow('escapes workdir');
  });

  test('root narrows the jail below the workdir', () => {
    const inner = join(cwd, 'inner');
    mkdirSync(inner, { recursive: true });
    writeFileSync(join(inner, 'ok.txt'), 'x');
    expect(resolveWorkdirPath(cwd, join(inner, 'ok.txt'), inner)).toBe(join(inner, 'ok.txt'));
    expect(() => resolveWorkdirPath(cwd, join(cwd, 'note.txt'), inner)).toThrow('escapes workdir');
  });

  test('symlink escaping the jail is rejected', () => {
    symlinkSync(join(outside, 'secret.txt'), join(cwd, 'leak.txt'));
    expect(() => resolveWorkdirPath(cwd, join(cwd, 'leak.txt'))).toThrow('escapes workdir');
  });

  test('async resolver matches containment and symlink checks', async () => {
    await expect(resolveWorkdirPathAsync(cwd, 'note.txt')).resolves.toBe(join(cwd, 'note.txt'));
    await expect(resolveWorkdirPathAsync(cwd, join(outside, 'secret.txt'))).rejects.toThrow(
      'escapes workdir',
    );
    symlinkSync(join(outside, 'secret.txt'), join(cwd, 'leak-async.txt'));
    await expect(resolveWorkdirPathAsync(cwd, join(cwd, 'leak-async.txt'))).rejects.toThrow(
      'escapes workdir',
    );
  });
});

describe('resolveAllowedPath', () => {
  let home: string;
  let cwd: string;
  let workspace: string;

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-allowedroots-')));
    cwd = join(home, 'sandbox');
    workspace = join(home, 'workspace');
    mkdirSync(cwd, { recursive: true });
    mkdirSync(workspace, { recursive: true });
    writeFileSync(join(cwd, 'note.txt'), 'x');
    writeFileSync(join(workspace, 'cursor.json'), '{}');
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  test('resolves absolute targets inside allowed roots beyond the workdir', () => {
    expect(resolveAllowedPath(cwd, join(workspace, 'cursor.json'), [workspace])).toBe(
      join(workspace, 'cursor.json'),
    );
  });

  test('resolves relative targets against the workdir', () => {
    expect(resolveAllowedPath(cwd, 'note.txt', [workspace])).toBe(join(cwd, 'note.txt'));
  });

  test('rejects targets outside the workdir and all allowed roots', () => {
    expect(() => resolveAllowedPath(cwd, join(home, 'secret.txt'), [workspace])).toThrow(
      'escapes workdir',
    );
  });

  test('root still narrows the jail below the workdir', () => {
    expect(() =>
      resolveAllowedPath(cwd, join(cwd, 'note.txt'), [workspace], join(cwd, 'inner')),
    ).toThrow('escapes workdir');
  });

  test('async resolver allows roots and rejects escapes', async () => {
    await expect(
      resolveAllowedPathAsync(cwd, join(workspace, 'cursor.json'), [workspace]),
    ).resolves.toBe(join(workspace, 'cursor.json'));
    await expect(
      resolveAllowedPathAsync(cwd, join(home, 'secret.txt'), [workspace]),
    ).rejects.toThrow('escapes workdir');
  });
});

describe('displayPath', () => {
  test('renders inside the run root as a POSIX relative path', () => {
    expect(displayPath(join('/org/thread', 'sandbox/read-image/x.jpg'), '/org/thread')).toBe(
      'sandbox/read-image/x.jpg',
    );
    expect(displayPath('/srv/project/../project/src/a.ts', '/srv/project')).toBe('src/a.ts');
  });

  test('renders outside the run root and without a root as an absolute path', () => {
    expect(displayPath('/elsewhere/x.png', '/srv/project')).toBe('/elsewhere/x.png');
    expect(displayPath('/elsewhere/x.png', undefined)).toBe('/elsewhere/x.png');
    expect(displayPath('/srv/project', '/srv/project')).toBe('/srv/project');
  });
});
