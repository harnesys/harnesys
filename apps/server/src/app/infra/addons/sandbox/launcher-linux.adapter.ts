import { closeSync, mkdtempSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import {
  buildKernelSeccompFilter,
  buildSeccompFilter,
  buildSeccompPreload,
  bwrapArgv,
  bwrapAvailable,
  SECCOMP_SPAWN_FD,
  seccompArchFor,
} from '@harnesys/os-sandbox';
import type { SandboxSpawnSpec, SpawnedAddonProcess } from './sandbox-launcher.port.ts';
import { SandboxLauncherPort, whitelistedAddonEnv } from './sandbox-launcher.port.ts';
import { spawnPiped } from './spawn-piped.ts';

@Injectable()
export class LauncherLinuxAdapter extends SandboxLauncherPort {
  readonly mechanism = 'bubblewrap';

  available(): boolean {
    return bwrapAvailable();
  }

  async spawn(spec: SandboxSpawnSpec): Promise<SpawnedAddonProcess> {
    const arch = seccompArchFor(process.arch);
    if (arch === null) {
      throw new Error(`addon sandbox unavailable: no seccomp table for ${process.arch}`);
    }
    const preloadPath = writePreload(buildSeccompFilter(arch), 'harnesys-addon-seccomp-');
    const [interpreter, ...interpreterArgs] = spec.command;
    if (interpreter === undefined) {
      throw new Error(`addon ${spec.addonId} has an empty spawn command`);
    }
    const command = [
      ...bwrapCommand(spec),
      interpreter,
      '--preload',
      preloadPath,
      ...interpreterArgs,
    ];
    const spawned = spawnPiped(command, spec.packageRoot, whitelistedAddonEnv(spec), ['socket-fd']);
    const filterFd = spawned.extraFds[0];
    if (typeof filterFd !== 'number') {
      spawned.child.kill(9);
      throw new Error('addon sandbox unavailable: seccomp fd slot was not exposed');
    }
    try {
      writeAllSync(filterFd, buildKernelSeccompFilter(arch));
    } finally {
      closeSync(filterFd);
    }
    return { stdio: spawned.stdio, child: spawned.child };
  }
}

export function bwrapCommand(spec: SandboxSpawnSpec): string[] {
  return bwrapArgv({
    writePaths: [spec.dataDir, tmpdir()],
    network: 'deny',
    seccompFd: SECCOMP_SPAWN_FD,
  });
}

function writePreload(filter: Uint8Array, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const path = join(dir, 'seccomp-preload.ts');
  writeFileSync(path, buildSeccompPreload(filter));
  return path;
}

function writeAllSync(fd: number, data: Uint8Array): void {
  let written = 0;
  while (written < data.length) {
    written += writeSync(fd, data, written);
  }
}
