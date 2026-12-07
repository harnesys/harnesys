import { ToolchainRuntimeInstallException } from '../../domain/toolchain/toolchain.error.ts';
import { findRuntimeTool, runRuntimeCommand } from './runtime-command.ts';
import {
  compareRuntimeVersionsDesc,
  latestRuntime,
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

const PYTHON_ROOTS: RuntimeScanRoot[] = [
  {
    manager: 'pyenv',
    subpaths: ['.pyenv/versions'],
    binCandidates: [['bin']],
    executables: ['python3', 'python'],
    versionOf: (name) => (/^\d+\.\d+/.test(name) ? name : null),
    actions: ['update', 'reinstall', 'remove'],
  },
  {
    manager: 'uv',
    subpaths: ['.local/share/uv/python'],
    binCandidates: [['bin']],
    executables: ['python3', 'python'],
    versionOf: pythonUvVersionOf,
    actions: ['update', 'reinstall', 'remove'],
  },
  {
    manager: 'mise',
    subpaths: ['.local/share/mise/installs/python'],
    binCandidates: [['bin']],
    executables: ['python3', 'python'],
    versionOf: (name) => (/^\d+\.\d+/.test(name) ? name : null),
    actions: [],
  },
  {
    manager: 'asdf',
    subpaths: ['.asdf/installs/python'],
    binCandidates: [['bin']],
    executables: ['python3', 'python'],
    versionOf: (name) => (/^\d+\.\d+/.test(name) ? name : null),
    actions: [],
  },
];

export const pythonRuntimeProvider: ToolchainRuntimeProvider = {
  language: 'python',

  scan(home: string): ScannedRuntime[] {
    return scanRuntimeRoots({ home, language: 'python', roots: PYTHON_ROOTS }).sort(
      compareRuntimeVersionsDesc,
    );
  },

  installer(context: RuntimeContext): 'uv' | 'pyenv' | null {
    if (findUv(context) !== undefined) {
      return 'uv';
    }
    return findPyenv(context) === undefined ? null : 'pyenv';
  },

  async install(context: RuntimeContext, version: string): Promise<ScannedRuntime> {
    return attemptPython(async () => {
      const requested = normalizePythonVersion(version);
      const uv = findUv(context);
      if (uv !== undefined) {
        await runRuntimeCommand(uv, ['python', 'install', requested], context);
        return requirePython(context.home, requested);
      }
      const pyenv = findPyenv(context);
      if (pyenv !== undefined) {
        const exact = await latestPyenvVersion(context, pyenv, requested);
        await runRuntimeCommand(pyenv, ['install', '--skip-existing', exact], context);
        return requirePython(context.home, exact);
      }
      throw new ToolchainRuntimeInstallException(
        'Python installs need uv or pyenv on PATH. Install uv (https://docs.astral.sh/uv) or pyenv, then refresh.',
      );
    });
  },

  async reinstall(context: RuntimeContext, entry: ScannedRuntime): Promise<ScannedRuntime> {
    assertRuntimeAction(entry, 'reinstall');
    return attemptPython(async () => {
      if (entry.manager === 'uv') {
        const uv = requireTool(context, ['uv'], 'uv');
        removeRuntimeDir(entry.rootDir);
        await runRuntimeCommand(uv, ['python', 'install', entry.version], context);
        return findById(context.home, entry.id) ?? requirePython(context.home, entry.version);
      }
      const pyenv = requireTool(context, ['pyenv'], 'pyenv');
      removeRuntimeDir(entry.rootDir);
      await runRuntimeCommand(pyenv, ['install', '--skip-existing', entry.version], context);
      return findById(context.home, entry.id) ?? requirePython(context.home, entry.version);
    });
  },

  async update(context: RuntimeContext, entry: ScannedRuntime): Promise<RuntimeUpdateResult> {
    assertRuntimeAction(entry, 'update');
    const prefix = minorPrefix(entry.version);
    return attemptPythonUpdate(async () => {
      if (entry.manager === 'uv') {
        const uv = requireTool(context, ['uv'], 'uv');
        await runRuntimeCommand(uv, ['python', 'upgrade', prefix], context);
        const runtime = latestMatching(context.home, prefix) ?? entry;
        return { runtime, changed: runtime.id !== entry.id };
      }
      const pyenv = requireTool(context, ['pyenv'], 'pyenv');
      const latest = await latestPyenvVersion(context, pyenv, prefix);
      if (compareVersions(latest, entry.version) >= 0) {
        return { runtime: entry, changed: false };
      }
      await runRuntimeCommand(pyenv, ['install', '--skip-existing', latest], context);
      const runtime = latestMatching(context.home, latest) ?? entry;
      return { runtime, changed: runtime.id !== entry.id };
    });
  },

  async remove(_context: RuntimeContext, entry: ScannedRuntime): Promise<void> {
    assertRuntimeAction(entry, 'remove');
    removeRuntimeDir(entry.rootDir);
  },
};

function pythonUvVersionOf(name: string): string | null {
  const match = /^(?:cpython|pypy)-(\d+\.\d+\.\d+)/.exec(name);
  return match?.[1] ?? null;
}

function findUv(context: RuntimeContext): string | undefined {
  return findRuntimeTool(context, ['uv']);
}

function findPyenv(context: RuntimeContext): string | undefined {
  return findRuntimeTool(context, ['pyenv']);
}

function requireTool(context: RuntimeContext, names: readonly string[], label: string): string {
  const tool = findRuntimeTool(context, names);
  if (tool === undefined) {
    throw new ToolchainRuntimeInstallException(
      `${label} is required for this action but is not on PATH`,
    );
  }
  return tool;
}

function normalizePythonVersion(version: string): string {
  return version.trim().replace(/^v/, '');
}

function minorPrefix(version: string): string {
  const [major, minor] = numericParts(version);
  return minor === undefined ? String(major) : `${major}.${minor}`;
}

function scanPython(home: string): ScannedRuntime[] {
  return scanRuntimeRoots({ home, language: 'python', roots: PYTHON_ROOTS }).sort(
    compareRuntimeVersionsDesc,
  );
}

function requirePython(home: string, requested: string): ScannedRuntime {
  const normalized = normalizePythonVersion(requested);
  const matches = scanPython(home).filter(
    (entry) => entry.version === normalized || entry.version.startsWith(`${normalized}.`),
  );
  const entry = latestRuntime(matches);
  if (entry === undefined) {
    throw new ToolchainRuntimeInstallException(
      `python ${requested} installation finished but no matching interpreter was found`,
    );
  }
  return entry;
}

function findById(home: string, id: string): ScannedRuntime | undefined {
  return scanPython(home).find((entry) => entry.id === id);
}

function latestMatching(home: string, prefix: string): ScannedRuntime | undefined {
  const matches = scanPython(home).filter(
    (entry) => entry.version === prefix || entry.version.startsWith(`${prefix}.`),
  );
  return latestRuntime(matches);
}

async function latestPyenvVersion(
  context: RuntimeContext,
  pyenv: string,
  prefix: string,
): Promise<string> {
  const output = await runRuntimeCommand(pyenv, ['install', '--list'], context, 60_000);
  const versions = output
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        /^\d+\.\d+(\.\d+)?/.test(line) && (line === prefix || line.startsWith(`${prefix}.`)),
    )
    .map((version) => ({ version, id: version }));
  const latest = latestRuntime(versions);
  if (latest === undefined) {
    throw new ToolchainRuntimeInstallException(`pyenv has no build matching "${prefix}"`);
  }
  return latest.version;
}

function compareVersions(left: string, right: string): number {
  return compareRuntimeVersionsDesc({ version: left, id: left }, { version: right, id: right });
}

async function attemptPython(operation: () => Promise<ScannedRuntime>): Promise<ScannedRuntime> {
  try {
    return await operation();
  } catch (error) {
    throw pythonInstallError(error);
  }
}

async function attemptPythonUpdate(
  operation: () => Promise<RuntimeUpdateResult>,
): Promise<RuntimeUpdateResult> {
  try {
    return await operation();
  } catch (error) {
    throw pythonInstallError(error);
  }
}

function pythonInstallError(error: unknown): ToolchainRuntimeInstallException {
  if (error instanceof ToolchainRuntimeInstallException) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new ToolchainRuntimeInstallException(`python install failed: ${message}`);
}
