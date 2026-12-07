import { ToolchainRuntimeInstallException } from '../../domain/toolchain/toolchain.error.ts';
import { downloadGoVersion, resolveGoVersion } from './go-installer.ts';
import {
  compareRuntimeVersionsDesc,
  numericParts,
  type RuntimeScanRoot,
  scanRuntimeRoots,
} from './runtime-discovery.ts';
import {
  assertRuntimeAction,
  type RuntimeContext,
  type RuntimeUpdateResult,
  removeRuntimeDir,
  type ScannedRuntime,
  type ToolchainRuntimeProvider,
} from './runtime-types.ts';

const GO_ROOTS: RuntimeScanRoot[] = [
  {
    manager: 'go',
    subpaths: ['.sdk', 'go/sdk'],
    binCandidates: [['bin']],
    executables: ['go'],
    versionOf: goVersionOf,
    idOf: (name) => `go-${name.replace(/^go/, '')}`,
    actions: ['update', 'reinstall', 'remove'],
  },
  {
    manager: 'mise',
    subpaths: ['.local/share/mise/installs/go'],
    binCandidates: [['bin']],
    executables: ['go'],
    versionOf: goVersionOf,
    actions: [],
  },
  {
    manager: 'asdf',
    subpaths: ['.asdf/installs/go'],
    binCandidates: [['bin']],
    executables: ['go'],
    versionOf: goVersionOf,
    actions: [],
  },
];

export const goRuntimeProvider: ToolchainRuntimeProvider = {
  language: 'go',

  scan(home: string): ScannedRuntime[] {
    return scanRuntimeRoots({ home, language: 'go', roots: GO_ROOTS }).sort(
      compareRuntimeVersionsDesc,
    );
  },

  installer(): 'bundled' {
    return 'bundled';
  },

  async install(context: RuntimeContext, version: string): Promise<ScannedRuntime> {
    return attemptGo(() => downloadGoVersion({ version, home: context.home }));
  },

  async reinstall(context: RuntimeContext, entry: ScannedRuntime): Promise<ScannedRuntime> {
    assertRuntimeAction(entry, 'reinstall');
    return attemptGo(() =>
      downloadGoVersion({ version: entry.version, home: context.home, force: true }),
    );
  },

  async update(context: RuntimeContext, entry: ScannedRuntime): Promise<RuntimeUpdateResult> {
    assertRuntimeAction(entry, 'update');
    const [major, minor] = numericParts(entry.version);
    const line = minor === undefined ? String(major) : `${major}.${minor}`;
    return attemptGoUpdate(async () => {
      const latest = await resolveGoVersion(line);
      if (compareVersions(latest, entry.version) >= 0) {
        return { runtime: entry, changed: false };
      }
      const runtime = await downloadGoVersion({ version: latest, home: context.home });
      return { runtime, changed: true };
    });
  },

  async remove(_context: RuntimeContext, entry: ScannedRuntime): Promise<void> {
    assertRuntimeAction(entry, 'remove');
    removeRuntimeDir(entry.rootDir);
  },
};

function goVersionOf(name: string): string | null {
  const match = /^(?:go)?(\d+\.\d+(?:\.\d+)?)$/.exec(name);
  return match?.[1] ?? null;
}

async function attemptGo(operation: () => Promise<ScannedRuntime>): Promise<ScannedRuntime> {
  try {
    return await operation();
  } catch (error) {
    throw goInstallError(error);
  }
}

async function attemptGoUpdate(
  operation: () => Promise<RuntimeUpdateResult>,
): Promise<RuntimeUpdateResult> {
  try {
    return await operation();
  } catch (error) {
    throw goInstallError(error);
  }
}

function goInstallError(error: unknown): ToolchainRuntimeInstallException {
  if (error instanceof ToolchainRuntimeInstallException) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new ToolchainRuntimeInstallException(`Go install failed: ${message}`);
}

function compareVersions(left: string, right: string): number {
  return compareRuntimeVersionsDesc({ version: left, id: left }, { version: right, id: right });
}
