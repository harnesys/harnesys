import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigAdapter } from './machine-config.adapter.ts';

describe('MachineConfigAdapter cache', () => {
  const dirs: string[] = [];

  function createAdapter(port = 4100) {
    const dir = mkdtempSync(join(tmpdir(), 'machine-config-adapter-'));
    dirs.push(dir);
    const configPath = join(dir, 'config.json');
    const layout: HostFsLayoutPort = {
      configPath: () => configPath,
      ensureHome: () => {},
    } as never;
    const appConfig: AppConfig = {
      server: { port },
      harnesys: { publicUrl: '' },
    } as never;
    return { configPath, adapter: new MachineConfigAdapter(layout, appConfig) };
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('caches get() reads and invalidates on set() and external file changes', () => {
    const { configPath, adapter } = createAdapter();
    const initial = adapter.get();
    expect(initial.listen).toBe('127.0.0.1:4100');

    // Mutating returned object does not corrupt cached host config.
    initial.name = 'mutated-local';
    expect(adapter.get().name).not.toBe('mutated-local');

    // set() updates cache immediately.
    const next = { ...adapter.get(), name: 'Updated Host' };
    adapter.set(next);
    expect(adapter.get().name).toBe('Updated Host');

    // External modification on disk invalidates cache via mtime/size check.
    const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as {
      host: Record<string, unknown>;
    };
    parsed.host.name = 'External Host Edit';
    writeFileSync(configPath, `${JSON.stringify(parsed, null, 2)}\n`);
    const future = new Date(Date.now() + 5_000);
    utimesSync(configPath, future, future);

    expect(adapter.get().name).toBe('External Host Edit');
  });
});
