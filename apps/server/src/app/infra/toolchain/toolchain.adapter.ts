import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Injectable, type ModuleInitHook } from '@harnesys/brix';
import type {
  ToolchainDiscovery,
  ToolchainLanguage,
  ToolchainMode,
  ToolchainRuntimeVersion,
  ToolchainSettings,
} from '@harnesys/contracts';
import { TOOLCHAIN_RUNTIME_SETTING_KEY } from '@harnesys/contracts';
import { defaultShell } from 'harnesys';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { ToolchainRuntimeNotFoundException } from '../../domain/toolchain/toolchain.error.ts';
import {
  ToolchainPort,
  type ToolchainResolution,
  type ToolchainRuntimeUpdate,
} from '../../domain/toolchain/toolchain.port.ts';
import { isExecutable, loginShellPath, splitPathEnv } from './effective-path.ts';
import { pickRuntime } from './runtime-discovery.ts';
import { RUNTIME_PROVIDERS, runtimeProviderFor } from './runtime-providers.ts';
import type { ScannedRuntime } from './runtime-types.ts';
import {
  assembleDirs,
  commandStatus,
  detectedShells,
  globalBinDirs,
  overrideDirs,
  resolveShellPath,
} from './toolchain-discovery.ts';

@Injectable()
export class ToolchainAdapter extends ToolchainPort implements ModuleInitHook {
  private readonly cache = new Map<string, ToolchainResolution>();
  private readonly probedPath = new Map<string, string[]>();
  private readonly probing = new Set<string>();
  private readonly probeWaiters = new Map<string, Set<string>>();

  constructor(private readonly orgSettings: OrgSettingsPort) {
    super();
  }

  onModuleInit(): void {
    for (const shellPath of this.shellCandidates()) {
      void this.probeShell(shellPath, undefined);
    }
  }

  override resolve(orgId: string): ToolchainResolution {
    const cached = this.cache.get(orgId);
    if (cached !== undefined) {
      return cached;
    }
    const resolution = this.compute(orgId);
    this.cache.set(orgId, resolution);
    return resolution;
  }

  override hasBinary(orgId: string, command: string): boolean {
    const overrides = this.overrides(orgId);
    const override = overrides[command];
    if (override !== undefined && override.length > 0) {
      return true;
    }
    if (command.includes('/') || command.includes('\\')) {
      return isExecutable(command);
    }
    for (const dir of this.resolve(orgId).dirs) {
      if (dir.length > 0 && isExecutable(join(dir, command))) {
        return true;
      }
    }
    return false;
  }

  override overrides(orgId: string): Record<string, string> {
    return this.orgSettings.get(orgId).toolchain.commandOverrides;
  }

  override invalidate(orgId: string): void {
    this.cache.delete(orgId);
  }

  override async discover(orgId: string, commands: readonly string[]): Promise<ToolchainDiscovery> {
    const settings = this.orgSettings.get(orgId).toolchain;
    const resolution = this.resolve(orgId);
    const names = [...new Set([...commands, ...Object.keys(settings.commandOverrides)])];
    const home = homedir();
    const scanned = this.scanAll(home);
    return {
      shells: detectedShells(),
      runtimes: scanned.map(toRuntime),
      activeRuntimes: {
        node: this.activeRuntime('node', settings, scanned, home)?.id ?? null,
        python: this.activeRuntime('python', settings, scanned, home)?.id ?? null,
        rust: this.activeRuntime('rust', settings, scanned, home)?.id ?? null,
        go: this.activeRuntime('go', settings, scanned, home)?.id ?? null,
      },
      installers: {
        node: runtimeProviderFor('node').installer(this.context(orgId)) ?? 'bundled',
        python: runtimeProviderFor('python').installer(this.context(orgId)),
        rust: runtimeProviderFor('rust').installer(this.context(orgId)),
        go: runtimeProviderFor('go').installer(this.context(orgId)) ?? 'bundled',
      },
      effectiveDirs: resolution.dirs,
      commands: names.map((command) =>
        commandStatus(command, settings.commandOverrides, resolution.dirs),
      ),
      mode: settings.mode,
    };
  }

  override async installRuntime(
    orgId: string,
    language: ToolchainLanguage,
    version: string,
  ): Promise<ToolchainRuntimeVersion> {
    const entry = await runtimeProviderFor(language).install(this.context(orgId), version.trim());
    this.invalidate(orgId);
    return toRuntime(entry);
  }

  override async reinstallRuntime(
    orgId: string,
    language: ToolchainLanguage,
    runtimeId: string,
  ): Promise<ToolchainRuntimeVersion> {
    const entry = await runtimeProviderFor(language).reinstall(
      this.context(orgId),
      this.findEntry(language, runtimeId),
    );
    this.invalidate(orgId);
    return toRuntime(entry);
  }

  override async updateRuntime(
    orgId: string,
    language: ToolchainLanguage,
    runtimeId: string,
  ): Promise<ToolchainRuntimeUpdate> {
    const result = await runtimeProviderFor(language).update(
      this.context(orgId),
      this.findEntry(language, runtimeId),
    );
    this.invalidate(orgId);
    return { runtime: toRuntime(result.runtime), changed: result.changed };
  }

  override async removeRuntime(
    orgId: string,
    language: ToolchainLanguage,
    runtimeId: string,
  ): Promise<void> {
    await runtimeProviderFor(language).remove(
      this.context(orgId),
      this.findEntry(language, runtimeId),
    );
    this.invalidate(orgId);
  }

  private scanAll(home: string): ScannedRuntime[] {
    return RUNTIME_PROVIDERS.flatMap((provider) => provider.scan(home));
  }

  private activeRuntime(
    language: ToolchainLanguage,
    settings: ToolchainSettings,
    scanned: readonly ScannedRuntime[],
    home: string,
  ): ScannedRuntime | undefined {
    const entries = scanned.filter((entry) => entry.language === language);
    const setting = runtimeSetting(settings, language);
    const provider = runtimeProviderFor(language);
    if (setting === 'auto' && provider.active !== undefined) {
      return provider.active(home, entries);
    }
    return pickRuntime(entries, setting);
  }

  private findEntry(language: ToolchainLanguage, runtimeId: string): ScannedRuntime {
    const entry = runtimeProviderFor(language)
      .scan(homedir())
      .find((candidate) => candidate.id === runtimeId);
    if (entry === undefined) {
      throw new ToolchainRuntimeNotFoundException(runtimeId);
    }
    return entry;
  }

  private context(orgId: string): { home: string; pathEnv: string } {
    return { home: homedir(), pathEnv: this.resolve(orgId).pathEnv };
  }

  private shellCandidates(): string[] {
    const envShell = process.env.SHELL;
    return [
      ...new Set([
        ...(envShell !== undefined && envShell.length > 0 ? [envShell] : []),
        ...detectedShells().map((shell) => shell.path),
      ]),
    ];
  }

  private async probeShell(shellPath: string, orgId: string | undefined): Promise<void> {
    const waiters = this.probeWaiters.get(shellPath) ?? new Set<string>();
    if (orgId !== undefined) {
      waiters.add(orgId);
    }
    this.probeWaiters.set(shellPath, waiters);
    if (this.probing.has(shellPath)) {
      return;
    }
    this.probing.add(shellPath);
    const probed = await loginShellPath(shellPath).catch(() => undefined);
    this.probing.delete(shellPath);
    this.probedPath.set(shellPath, splitPathEnv(probed ?? process.env.PATH));
    for (const waiter of this.probeWaiters.get(shellPath) ?? []) {
      this.cache.delete(waiter);
    }
    this.probeWaiters.delete(shellPath);
  }

  private compute(orgId: string): ToolchainResolution {
    const settings = this.orgSettings.get(orgId).toolchain;
    const home = homedir();
    const scanned = this.scanAll(home);
    const pinnedDirs = RUNTIME_PROVIDERS.flatMap((provider) => {
      if (
        runtimeSetting(settings, provider.language) === 'auto' &&
        provider.prependOnAuto === false
      ) {
        return [];
      }
      const active = this.activeRuntime(provider.language, settings, scanned, home);
      return active === undefined ? [] : [active.binDir];
    });
    const dirs = assembleDirs({
      probed: this.probedDirs(settings, home, orgId),
      pinnedDirs,
      managedDirs: globalBinDirs(home),
      extraDirs: settings.extraPathDirs,
      overrideDirs: overrideDirs(settings.commandOverrides),
      home,
    });
    return {
      pathEnv: dirs.join(delimiter),
      dirs,
      shell: this.resolvedShell(settings, home),
    };
  }

  private resolvedShell(settings: { mode: ToolchainMode; shell: string }, home: string): string {
    const candidate = resolveShellPath(settings.shell, home, process.env.SHELL, detectedShells());
    if (candidate !== undefined && isExecutable(candidate)) {
      return candidate;
    }
    return defaultShell();
  }

  private probedDirs(
    settings: { mode: ToolchainMode; shell: string },
    home: string,
    orgId: string,
  ): string[] {
    if (settings.mode !== 'auto') {
      return [];
    }
    const shellPath = resolveShellPath(settings.shell, home, process.env.SHELL, detectedShells());
    if (shellPath === undefined) {
      return splitPathEnv(process.env.PATH);
    }
    const probed = this.probedPath.get(shellPath);
    if (probed !== undefined) {
      return probed;
    }
    void this.probeShell(shellPath, orgId);
    return splitPathEnv(process.env.PATH);
  }
}

function runtimeSetting(settings: ToolchainSettings, language: ToolchainLanguage): string {
  return settings[TOOLCHAIN_RUNTIME_SETTING_KEY[language]];
}

function toRuntime(entry: ScannedRuntime): ToolchainRuntimeVersion {
  return {
    id: entry.id,
    language: entry.language,
    manager: entry.manager,
    version: entry.version,
    binDir: entry.binDir,
    actions: entry.actions,
  };
}
