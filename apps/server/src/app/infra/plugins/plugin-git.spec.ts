import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginValidationException } from '../../domain/plugin/plugin.error.ts';
import {
  buildPluginCloneArgs,
  buildPluginGitArgs,
  clonePlugin,
  resolveGitSource,
} from './plugin-git.ts';

describe('plugin-git hardening', () => {
  test('resolveGitSource accepts https:// URLs and GitHub owner/repo shorthand', () => {
    expect(resolveGitSource('anthropics/claude-plugins-official')).toBe(
      'https://github.com/anthropics/claude-plugins-official.git',
    );
    expect(resolveGitSource('https://github.com/org/repo.git')).toBe(
      'https://github.com/org/repo.git',
    );
    expect(resolveGitSource('https://gitlab.example.com/group/plugin')).toBe(
      'https://gitlab.example.com/group/plugin',
    );
  });

  test('resolveGitSource and clonePlugin reject non-https protocols, flags, local paths, and private hosts', async () => {
    const blockedSources = [
      'file:///etc/passwd',
      'FILE:///tmp/repo',
      'ext::sh -c id',
      'EXT::sh -c id',
      'ssh://git@github.com/org/repo.git',
      'git@github.com:org/repo.git',
      'git://github.com/org/repo.git',
      'http://github.com/org/repo.git',
      'http://127.0.0.1/repo.git',
      'https://127.0.0.1/repo.git',
      'https://localhost/repo.git',
      'https://sub.localhost/repo.git',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/repo.git',
      'https://[::1]/repo.git',
      'https://[::ffff:127.0.0.1]/repo.git',
      '/tmp/local-repo',
      './relative-repo',
      '../parent-repo',
      '--upload-pack=sh',
      '-u/bin/sh',
      'https://github.com/org/repo.git\n--upload-pack=id',
      'https://github.com/org/repo.git --upload-pack=id',
      '../evil',
    ];

    for (const source of blockedSources) {
      expect(() => resolveGitSource(source)).toThrow(PluginValidationException);
      await expect(
        clonePlugin({ source, dest: join(tmpdir(), `never-created-${crypto.randomUUID()}`) }),
      ).rejects.toBeInstanceOf(PluginValidationException);
    }
  });

  test('clonePlugin rejects unsafe git refs', async () => {
    for (const badRef of ['--upload-pack=id', '-main', 'main\nevil', 'main\0evil', 'main evil']) {
      await expect(
        clonePlugin({
          source: 'https://example.com/org/repo.git',
          dest: join(tmpdir(), `never-created-${crypto.randomUUID()}`),
          ref: badRef,
        }),
      ).rejects.toBeInstanceOf(PluginValidationException);
    }
  });

  test('buildPluginGitArgs and buildPluginCloneArgs enforce hardened git flags and -- separator', () => {
    const cloneArgs = buildPluginCloneArgs({
      source: 'https://github.com/org/repo.git',
      dest: '/tmp/dest',
    });
    expect(cloneArgs).toEqual([
      'clone',
      '--depth',
      '1',
      '--no-recurse-submodules',
      '--',
      'https://github.com/org/repo.git',
      '/tmp/dest',
    ]);

    const fullArgs = buildPluginGitArgs(cloneArgs);
    expect(fullArgs).toEqual([
      '-c',
      'protocol.file.allow=never',
      '-c',
      'protocol.ext.allow=never',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'core.fsmonitor=false',
      'clone',
      '--depth',
      '1',
      '--no-recurse-submodules',
      '--',
      'https://github.com/org/repo.git',
      '/tmp/dest',
    ]);
  });
});
