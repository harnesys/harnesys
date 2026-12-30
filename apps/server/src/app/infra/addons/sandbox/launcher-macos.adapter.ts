import { tmpdir } from 'node:os';
import { Injectable } from '@harnesys/brix';
import {
  seatbeltProfile as buildSeatbeltProfile,
  seatbeltAvailable,
  wrapOsSandbox,
} from '@harnesys/os-sandbox';
import type { SandboxSpawnSpec, SpawnedAddonProcess } from './sandbox-launcher.port.ts';
import { SandboxLauncherPort, whitelistedAddonEnv } from './sandbox-launcher.port.ts';
import { spawnPiped } from './spawn-piped.ts';

@Injectable()
export class LauncherMacosAdapter extends SandboxLauncherPort {
  readonly mechanism = 'sandbox-exec';

  available(): boolean {
    return seatbeltAvailable();
  }

  async spawn(spec: SandboxSpawnSpec): Promise<SpawnedAddonProcess> {
    const wrapped = wrapOsSandbox({
      command: spec.command,
      cwd: spec.packageRoot,
      env: whitelistedAddonEnv(spec),
      policy: { mode: 'os', network: 'deny', env: 'whitelist' },
      kind: 'addon',
      writePaths: [spec.dataDir, tmpdir()],
      bunPath: process.execPath,
      packageRoot: spec.packageRoot,
    });
    return spawnPiped(wrapped.argv, wrapped.cwd, wrapped.env);
  }
}

export function seatbeltProfile(spec: SandboxSpawnSpec, bunPath: string, tmpRoot: string): string {
  return buildSeatbeltProfile({
    writePaths: [spec.dataDir, tmpRoot],
    network: 'deny',
    allowExec: false,
    bunPath,
    packageRoot: spec.packageRoot,
  });
}
