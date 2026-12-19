import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveExternalCliEnvironment } from './external-cli-environment.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function stubBinary(dir: string, name: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return path;
}

describe('resolveExternalCliEnvironment', () => {
  test('finds a binary in the organization extra PATH directories', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-eval-env-'));
    dirs.push(root);
    const extraDir = join(root, 'opencode-bin');
    const binary = stubBinary(extraDir, 'opencode');
    const environment = resolveExternalCliEnvironment(
      {
        resolve: () => ({ pathEnv: `${root}:/usr/bin`, dirs: [root, extraDir] }),
        overrides: () => ({}),
      },
      'org-1',
      'opencode',
    );

    expect(environment).toEqual({
      pathEnv: `${root}:/usr/bin`,
      binaryPath: binary,
    });
  });

  test('prefers an absolute command override and reports a missing override as unavailable', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-eval-env-'));
    dirs.push(root);
    const override = stubBinary(join(root, 'override'), 'opencode-custom');
    const toolchain = {
      resolve: () => ({ pathEnv: '/usr/bin', dirs: ['/usr/bin'] }),
      overrides: () => ({ opencode: override }),
    };

    expect(resolveExternalCliEnvironment(toolchain, 'org-1', 'opencode').binaryPath).toBe(override);
    expect(
      resolveExternalCliEnvironment(
        {
          ...toolchain,
          overrides: () => ({ opencode: join(root, 'missing-opencode') }),
        },
        'org-1',
        'opencode',
      ).binaryPath,
    ).toBeNull();
  });
});
