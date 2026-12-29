import { describe, expect, test } from 'bun:test';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { SourcePathProtectedException } from '../../domain/source/source.error.ts';
import { assertNotProtected } from './detach-source.helpers.ts';

function fakePort<T>(value: object): T {
  return value as T;
}

const layout = fakePort<HostFsLayoutPort>({
  orgDataDir: () => '/tmp/harnesys-org-data-not-real',
  orgDir: () => '/tmp/harnesys-org-not-real',
  runDir: () => '/tmp/harnesys-run-not-real',
  pluginsDataDir: () => '/tmp/harnesys-plugins-not-real',
  orgSourcesDir: () => '/tmp/harnesys-sources-not-real',
});

describe('assertNotProtected', () => {
  test('rejects a protected root and a path that contains one', () => {
    const home = homedir();
    expect(() => assertNotProtected(layout, 'org', home)).toThrow(SourcePathProtectedException);
    expect(() => assertNotProtected(layout, 'org', join(home, '..'))).toThrow(
      SourcePathProtectedException,
    );
  });

  test('allows a path nested inside home that is not itself a protected root', () => {
    expect(() =>
      assertNotProtected(layout, 'org', join(homedir(), 'not-a-protected-root-xyz')),
    ).not.toThrow();
  });
});
