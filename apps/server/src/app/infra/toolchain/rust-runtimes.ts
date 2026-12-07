import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ToolchainRuntimeInstallException } from '../../domain/toolchain/toolchain.error.ts';
import { findRuntimeTool, runRuntimeCommand } from './runtime-command.ts';
import { scanRuntimeRoots } from './runtime-discovery.ts';
import {
  assertRuntimeAction,
  type RuntimeContext,
  type RuntimeUpdateResult,
  type ScannedRuntime,
  type ToolchainRuntimeProvider,
} from './runtime-types.ts';

export const rustRuntimeProvider: ToolchainRuntimeProvider = {
  language: 'rust',
  prependOnAuto: false,

  scan(home: string): ScannedRuntime[] {
    return scanRuntimeRoots({
      home,
      language: 'rust',
      roots: [
        {
          manager: 'rustup',
          subpaths: ['.rustup/toolchains'],
          binCandidates: [['bin']],
          executables: ['rustc'],
          versionOf: (name) => (name.length > 0 ? name : null),
          actions: ['update', 'reinstall', 'remove'],
        },
      ],
    }).sort((left, right) => left.version.localeCompare(right.version));
  },

  active(home: string, entries: readonly ScannedRuntime[]): ScannedRuntime | undefined {
    const defaultToolchain = rustupDefaultToolchain(home);
    if (defaultToolchain !== undefined) {
      const found = entries.find((entry) => entry.version === defaultToolchain);
      if (found !== undefined) {
        return found;
      }
    }
    return entries.find((entry) => entry.version.startsWith('stable')) ?? entries[0];
  },

  installer(context: RuntimeContext): 'rustup' | null {
    return findRuntimeTool(context, ['rustup']) === undefined ? null : 'rustup';
  },

  async install(context: RuntimeContext, version: string): Promise<ScannedRuntime> {
    return attemptRust(async () => {
      const rustup = requireRustup(context);
      await runRuntimeCommand(rustup, ['toolchain', 'install', version.trim()], context);
      return requireRustOf(context.home, version.trim());
    });
  },

  async reinstall(context: RuntimeContext, entry: ScannedRuntime): Promise<ScannedRuntime> {
    assertRuntimeAction(entry, 'reinstall');
    return attemptRust(async () => {
      const rustup = requireRustup(context);
      if (entry.version !== rustupDefaultToolchain(context.home)) {
        await runRuntimeCommand(rustup, ['toolchain', 'uninstall', entry.version], context);
      }
      await runRuntimeCommand(rustup, ['toolchain', 'install', entry.version], context);
      return findRust(context.home, entry.version) ?? entry;
    });
  },

  async update(context: RuntimeContext, entry: ScannedRuntime): Promise<RuntimeUpdateResult> {
    assertRuntimeAction(entry, 'update');
    return attemptRustUpdate(async () => {
      const rustup = requireRustup(context);
      const before = await rustcVersion(context, entry);
      await runRuntimeCommand(rustup, ['update', entry.version], context);
      const runtime = findRust(context.home, entry.version) ?? entry;
      const after = await rustcVersion(context, runtime);
      return {
        runtime,
        changed: before === undefined || after === undefined ? true : before !== after,
      };
    });
  },

  async remove(context: RuntimeContext, entry: ScannedRuntime): Promise<void> {
    assertRuntimeAction(entry, 'remove');
    if (entry.version === rustupDefaultToolchain(context.home)) {
      throw new ToolchainRuntimeInstallException(
        `${entry.version} is the rustup default toolchain; set another default with rustup first`,
      );
    }
    const rustup = requireRustup(context);
    await runRuntimeCommand(rustup, ['toolchain', 'uninstall', entry.version], context);
  },
};

function rustupDefaultToolchain(home: string): string | undefined {
  const file = join(home, '.rustup/settings.toml');
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    const parsed = Bun.TOML.parse(readFileSync(file, 'utf8')) as {
      default_toolchain?: unknown;
    };
    return typeof parsed.default_toolchain === 'string' ? parsed.default_toolchain : undefined;
  } catch {
    return undefined;
  }
}

function requireRustup(context: RuntimeContext): string {
  const rustup = findRuntimeTool(context, ['rustup']);
  if (rustup === undefined) {
    throw new ToolchainRuntimeInstallException(
      'rustup is required for this action but is not on PATH',
    );
  }
  return rustup;
}

function requireRustOf(home: string, requested: string): ScannedRuntime {
  const found = findRust(home, requested);
  if (found === undefined) {
    throw new ToolchainRuntimeInstallException(
      `Rust toolchain "${requested}" installation finished but was not discovered`,
    );
  }
  return found;
}

function findRust(home: string, requested: string): ScannedRuntime | undefined {
  const entries = rustRuntimeProvider.scan(home);
  return (
    entries.find((entry) => entry.version === requested) ??
    entries.find((entry) => entry.version.startsWith(requested))
  );
}

async function rustcVersion(
  context: RuntimeContext,
  entry: ScannedRuntime,
): Promise<string | undefined> {
  try {
    return await runRuntimeCommand(join(entry.binDir, 'rustc'), ['--version'], context, 30_000);
  } catch {
    return undefined;
  }
}

async function attemptRust(operation: () => Promise<ScannedRuntime>): Promise<ScannedRuntime> {
  try {
    return await operation();
  } catch (error) {
    throw rustInstallError(error);
  }
}

async function attemptRustUpdate(
  operation: () => Promise<RuntimeUpdateResult>,
): Promise<RuntimeUpdateResult> {
  try {
    return await operation();
  } catch (error) {
    throw rustInstallError(error);
  }
}

function rustInstallError(error: unknown): ToolchainRuntimeInstallException {
  if (error instanceof ToolchainRuntimeInstallException) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new ToolchainRuntimeInstallException(`Rust install failed: ${message}`);
}
