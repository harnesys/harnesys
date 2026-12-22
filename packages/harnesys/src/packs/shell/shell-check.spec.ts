import { describe, expect, test } from 'bun:test';
import { checkShellCommand, shellCheckTool } from './shell-check.ts';

describe('checkShellCommand', () => {
  test('denies a blocklisted command through an unknown wrapper with suffix details', () => {
    const result = checkShellCommand({
      command: 'sudo node script.js --publish',
      blocklist: ['node script.js --publish'],
    });
    expect(result.verdict).toBe('deny');
    expect(result.matchedPattern).toBe('node script.js --publish');
    expect(result.matchedSuffix).toBe('node script.js --publish');
    expect(result.reason).toContain('shell blocklist');
    expect(result.segments).toEqual(['sudo node script.js --publish']);
  });

  test('reports parsed segments and nested payloads', () => {
    const result = checkShellCommand({ command: 'echo start && bash -lc "git status"' });
    expect(result.verdict).toBe('ask');
    expect(result.segments).toEqual(['echo start', 'bash -lc "git status"']);
    expect(result.nested).toEqual(['git status']);
    expect(result.reason).toContain('dynamic or nested');
  });

  test('returns allow for an allowlisted command', () => {
    const result = checkShellCommand({ command: 'git status', allowlist: ['git status'] });
    expect(result.verdict).toBe('allow');
    expect(result.matchedPattern).toBe('git status');
  });

  test('returns deny from the shell floor without any user rules', () => {
    const result = checkShellCommand({ command: 'rm -rf ~' });
    expect(result.verdict).toBe('deny');
    expect(result.reason).toContain('shell floor');
  });

  test('returns ask for an empty command', () => {
    const result = checkShellCommand({ command: '   ' });
    expect(result.verdict).toBe('ask');
    expect(result.reason).toBe('empty command');
  });

  test('never spawns a process', () => {
    const originalSpawn = Bun.spawn;
    const originalSpawnSync = Bun.spawnSync;
    let spawnAttempts = 0;
    const forbidden = (): never => {
      spawnAttempts += 1;
      throw new Error('spawn must not be called');
    };
    Bun.spawn = forbidden as typeof Bun.spawn;
    Bun.spawnSync = forbidden as typeof Bun.spawnSync;
    try {
      const denied = checkShellCommand({
        command: 'sudo bash -c "rm -rf /"',
        blocklist: ['nothing'],
      });
      const asked = checkShellCommand({ command: 'find . | xargs git log' });
      const allowed = checkShellCommand({ command: 'git status', allowlist: ['git *'] });
      expect(denied.verdict).toBe('deny');
      expect(asked.verdict).toBe('ask');
      expect(allowed.verdict).toBe('allow');
    } finally {
      Bun.spawn = originalSpawn;
      Bun.spawnSync = originalSpawnSync;
    }
    expect(spawnAttempts).toBe(0);
  });
});

describe('shellCheckTool', () => {
  test('exposes the check as a read-only tool with no gate', () => {
    const definition = shellCheckTool();
    expect(definition.name).toBe('shell_check');
    expect(definition.sideEffect).toBe('read');
    expect(definition.gate).toBeUndefined();
  });

  test('execute uses the configured rules without spawning', () => {
    const definition = shellCheckTool({ blocklist: ['node script.js --publish'] });
    const result = definition.execute(
      { command: 'env FOO=1 node script.js --publish' },
      { cwd: '.', paths: { allow: [] } },
    ) as { verdict: string; matchedSuffix: string };
    expect(result.verdict).toBe('deny');
    expect(result.matchedSuffix).toBe('node script.js --publish');
  });

  test('uses configured allowlist and scope for redirect checks', () => {
    const definition = shellCheckTool({ allowlist: ['git *'] });
    const allowed = definition.execute(
      { command: 'git status' },
      { cwd: '/work', paths: { allow: [] } },
    ) as { verdict: string };
    expect(allowed.verdict).toBe('allow');
    const outside = definition.execute(
      { command: 'git status > /tmp/out.txt' },
      { cwd: '/work', paths: { allow: [], threadDir: '/work' } },
    ) as { verdict: string };
    expect(outside.verdict).toBe('ask');
  });
});
