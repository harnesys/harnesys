import { ToolchainRuntimeInstallException } from '../../domain/toolchain/toolchain.error.ts';
import { downloadNodeVersion, resolveNodeVersion } from './node-installer.ts';
import { compareRuntimeVersionsDesc, scanRuntimeRoots } from './runtime-discovery.ts';
import {
  assertRuntimeAction,
  type RuntimeContext,
  type RuntimeUpdateResult,
  removeRuntimeDir,
  type ScannedRuntime,
  type ToolchainRuntimeProvider,
} from './runtime-types.ts';

const NODE_ROOTS = [
  { manager: 'nvm', subpaths: ['.nvm/versions/node'], binCandidates: [['bin']] },
  {
    manager: 'fnm',
    subpaths: [
      'Library/Application Support/fnm/node-versions',
      '.local/share/fnm/node-versions',
      '.fnm/node-versions',
    ],
    binCandidates: [['installation', 'bin'], ['bin']],
  },
  { manager: 'volta', subpaths: ['.volta/tools/image/node'], binCandidates: [['bin']] },
  {
    manager: 'mise',
    subpaths: ['.local/share/mise/installs/node', '.config/mise/installs/node'],
    binCandidates: [['bin']],
  },
  { manager: 'asdf', subpaths: ['.asdf/installs/node'], binCandidates: [['bin']] },
];

export const nodeRuntimeProvider: ToolchainRuntimeProvider = {
  language: 'node',

  scan(home: string): ScannedRuntime[] {
    return scanRuntimeRoots({
      home,
      language: 'node',
      roots: NODE_ROOTS.map((root) => ({
        ...root,
        executables: ['node'],
        versionOf: nodeVersionOf,
        actions: root.manager === 'nvm' ? ['update', 'reinstall', 'remove'] : [],
      })),
    }).sort(compareRuntimeVersionsDesc);
  },

  installer(): 'bundled' {
    return 'bundled';
  },

  async install(context: RuntimeContext, version: string): Promise<ScannedRuntime> {
    return attemptNode(() => downloadNodeVersion({ version, home: context.home }));
  },

  async reinstall(context: RuntimeContext, entry: ScannedRuntime): Promise<ScannedRuntime> {
    assertRuntimeAction(entry, 'reinstall');
    return attemptNode(() =>
      downloadNodeVersion({ version: entry.version, home: context.home, force: true }),
    );
  },

  async update(context: RuntimeContext, entry: ScannedRuntime): Promise<RuntimeUpdateResult> {
    assertRuntimeAction(entry, 'update');
    const major = entry.version.replace(/^v/, '').split('.')[0] ?? entry.version;
    return attemptNodeUpdate(async () => {
      const latest = await resolveNodeVersion(major);
      if (compareVersions(latest, entry.version) >= 0) {
        return { runtime: entry, changed: false };
      }
      const runtime = await downloadNodeVersion({ version: latest, home: context.home });
      return { runtime, changed: true };
    });
  },

  async remove(_context: RuntimeContext, entry: ScannedRuntime): Promise<void> {
    assertRuntimeAction(entry, 'remove');
    removeRuntimeDir(entry.rootDir);
  },
};

function nodeVersionOf(name: string): string | null {
  if (!/^v?\d+(\.\d+){0,2}$/.test(name)) {
    return null;
  }
  return name.startsWith('v') ? name : `v${name}`;
}

async function attemptNode(operation: () => Promise<ScannedRuntime>): Promise<ScannedRuntime> {
  try {
    return await operation();
  } catch (error) {
    throw nodeInstallError(error);
  }
}

async function attemptNodeUpdate(
  operation: () => Promise<RuntimeUpdateResult>,
): Promise<RuntimeUpdateResult> {
  try {
    return await operation();
  } catch (error) {
    throw nodeInstallError(error);
  }
}

function nodeInstallError(error: unknown): ToolchainRuntimeInstallException {
  if (error instanceof ToolchainRuntimeInstallException) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new ToolchainRuntimeInstallException(`node install failed: ${message}`);
}

function compareVersions(left: string, right: string): number {
  return compareRuntimeVersionsDesc({ version: left, id: left }, { version: right, id: right });
}
