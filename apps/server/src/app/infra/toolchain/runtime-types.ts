import { rmSync } from 'node:fs';
import type {
  ToolchainInstaller,
  ToolchainLanguage,
  ToolchainRuntimeAction,
  ToolchainRuntimeVersion,
} from '@harnesys/contracts';
import { ToolchainRuntimeInstallException } from '../../domain/toolchain/toolchain.error.ts';

export interface ScannedRuntime extends ToolchainRuntimeVersion {
  rootDir: string;
}

export function removeRuntimeDir(rootDir: string): void {
  try {
    rmSync(rootDir, { recursive: true, force: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ToolchainRuntimeInstallException(`could not remove ${rootDir}: ${message}`);
  }
}

export function assertRuntimeAction(entry: ScannedRuntime, action: ToolchainRuntimeAction): void {
  if (entry.actions.includes(action)) {
    return;
  }
  throw new ToolchainRuntimeInstallException(
    `${action} for ${entry.manager} ${entry.version} is not managed by Harnesys; use ${entry.manager} itself`,
  );
}

export interface RuntimeContext {
  home: string;
  pathEnv: string;
}

export interface RuntimeUpdateResult {
  runtime: ScannedRuntime;
  changed: boolean;
}

export interface ToolchainRuntimeProvider {
  language: ToolchainLanguage;
  scan(home: string): ScannedRuntime[];
  active?(home: string, entries: readonly ScannedRuntime[]): ScannedRuntime | undefined;
  prependOnAuto?: boolean;
  installer(context: RuntimeContext): ToolchainInstaller | null;
  install(context: RuntimeContext, version: string): Promise<ScannedRuntime>;
  reinstall(context: RuntimeContext, entry: ScannedRuntime): Promise<ScannedRuntime>;
  update(context: RuntimeContext, entry: ScannedRuntime): Promise<RuntimeUpdateResult>;
  remove(context: RuntimeContext, entry: ScannedRuntime): Promise<void>;
}
