import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  isOpencodeVersionSupported,
  OPENCODE_MIN_VERSION,
  OpencodeDriver,
  parseOpencodeVersion,
} from './opencode-driver.ts';

function withWhich<T>(value: string | null, run: () => Promise<T>): Promise<T> {
  const originalWhich = Bun.which;
  Bun.which = ((command: string) => (command === 'opencode' ? value : null)) as typeof Bun.which;
  return run().finally(() => {
    Bun.which = originalWhich;
  });
}

describe('OpencodeDriver probe', () => {
  test('requires the opencode binary and reports the minimum version', async () => {
    const probe = await withWhich(null, () => new OpencodeDriver(async () => null).probe());
    expect(probe).toEqual({
      available: false,
      unavailableReason: 'binary_missing',
      minimumVersion: OPENCODE_MIN_VERSION,
    });
  });

  test('rejects unsupported old or unreadable versions', async () => {
    const oldProbe = await withWhich('/usr/local/bin/opencode', () =>
      new OpencodeDriver(async () => 'opencode v2.5.9').probe(),
    );
    expect(oldProbe).toEqual({
      available: false,
      unavailableReason: 'version_unsupported',
      minimumVersion: OPENCODE_MIN_VERSION,
      installedVersion: '2.5.9',
    });

    const unreadableProbe = await withWhich('/usr/local/bin/opencode', () =>
      new OpencodeDriver(async () => null).probe(),
    );
    expect(unreadableProbe).toEqual({
      available: false,
      unavailableReason: 'version_unsupported',
      minimumVersion: OPENCODE_MIN_VERSION,
    });
  });

  test('accepts the minimum version and newer releases', async () => {
    for (const version of ['opencode v2.6.1', 'opencode v2.6.4', 'opencode v3.0.0']) {
      const probe = await withWhich('/usr/local/bin/opencode', () =>
        new OpencodeDriver(async () => version).probe(),
      );
      expect(probe.available).toBe(true);
      expect(probe.minimumVersion).toBe(OPENCODE_MIN_VERSION);
    }
  });

  test('parses and compares semantic versions', () => {
    expect(parseOpencodeVersion('opencode v2.6.4')).toBe('2.6.4');
    expect(parseOpencodeVersion('2.6.1')).toBe('2.6.1');
    expect(parseOpencodeVersion('unknown')).toBeNull();
    expect(isOpencodeVersionSupported('2.6.0')).toBe(false);
    expect(isOpencodeVersionSupported('2.6.1')).toBe(true);
    expect(isOpencodeVersionSupported('2.10.0')).toBe(true);
  });

  test('uses the toolchain binary path instead of the server process PATH', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-opencode-probe-'));
    try {
      const binary = join(dir, 'opencode');
      writeFileSync(binary, '#!/bin/sh\necho "opencode v2.6.4"\n', { mode: 0o755 });
      const probe = await withWhich(null, () =>
        new OpencodeDriver().probe({
          pathEnv: `${dir}:/usr/bin:/bin`,
          binaryPath: binary,
        }),
      );
      expect(probe).toEqual({
        available: true,
        minimumVersion: OPENCODE_MIN_VERSION,
        installedVersion: '2.6.4',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('reports binary_missing from the toolchain environment even if Bun.which finds one', async () => {
    const probe = await withWhich('/usr/local/bin/opencode', () =>
      new OpencodeDriver(async () => 'opencode v2.6.1').probe({
        pathEnv: '/usr/bin:/bin',
        binaryPath: null,
      }),
    );
    expect(probe).toEqual({
      available: false,
      unavailableReason: 'binary_missing',
      minimumVersion: OPENCODE_MIN_VERSION,
    });
  });
});
