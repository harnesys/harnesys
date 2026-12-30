import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildKernelSeccompFilter, seccompArchFor } from './seccomp-filter.ts';
import { buildSeccompPreload } from './seccomp-preload.ts';

const BWRAP = 'bwrap';
const PROBE_TIMEOUT_MS = 10_000;
const SECCOMP_PROBE_FD = 0;

export const SECCOMP_SPAWN_FD = 3;

export interface BwrapSpec {
  writePaths: readonly string[];
  network: 'deny' | 'allow';
  seccompFd?: number;
}

export function bwrapArgv(spec: BwrapSpec): string[] {
  const argv = [
    BWRAP,
    '--die-with-parent',
    '--new-session',
    '--unshare-user',
    '--unshare-pid',
    ...(spec.network === 'deny' ? ['--unshare-net'] : []),
    '--unshare-ipc',
    '--disable-userns',
    '--cap-drop',
    'ALL',
    '--ro-bind',
    '/',
    '/',
    '--proc',
    '/proc',
    '--dev',
    '/dev',
  ];
  if (spec.seccompFd !== undefined) {
    argv.push('--seccomp', String(spec.seccompFd));
  }
  for (const path of spec.writePaths) {
    argv.push('--bind-try', path, path);
  }
  return argv;
}

let probed: boolean | null = null;

export function bwrapAvailable(): boolean {
  if (probed !== null) {
    return probed;
  }
  probed = false;
  const arch = seccompArchFor(process.arch);
  if (process.platform !== 'linux' || arch === null || Bun.which(BWRAP) === null) {
    return probed;
  }
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-bwrap-probe-'));
  try {
    const preloadPath = join(dir, 'probe-preload.ts');
    writeFileSync(preloadPath, buildSeccompPreload(buildKernelSeccompFilter(arch)));
    const mainPath = join(dir, 'probe-main.ts');
    writeFileSync(mainPath, 'process.exit(0);\n');
    const probe = Bun.spawnSync(
      [
        ...bwrapArgv({ writePaths: [tmpdir()], network: 'deny', seccompFd: SECCOMP_PROBE_FD }),
        '--',
        'bun',
        '--preload',
        preloadPath,
        mainPath,
      ],
      {
        stdout: 'ignore',
        stderr: 'ignore',
        timeout: PROBE_TIMEOUT_MS,
        stdin: buildKernelSeccompFilter(arch),
      },
    );
    probed = probe.exitCode === 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return probed;
}

export function resetBwrapProbe(): void {
  probed = null;
}
