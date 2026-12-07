import type {
  ToolchainDiscovery,
  ToolchainLanguage,
  ToolchainRuntimeVersion,
} from '@harnesys/contracts';

export interface ToolchainResolution {
  pathEnv: string;
  dirs: string[];
  shell?: string;
}

export interface ToolchainRuntimeUpdate {
  runtime: ToolchainRuntimeVersion;
  changed: boolean;
}

export abstract class ToolchainPort {
  abstract resolve(orgId: string): ToolchainResolution;
  abstract hasBinary(orgId: string, command: string): boolean;
  abstract overrides(orgId: string): Record<string, string>;
  abstract invalidate(orgId: string): void;
  abstract discover(orgId: string, commands: readonly string[]): Promise<ToolchainDiscovery>;
  abstract installRuntime(
    orgId: string,
    language: ToolchainLanguage,
    version: string,
  ): Promise<ToolchainRuntimeVersion>;
  abstract reinstallRuntime(
    orgId: string,
    language: ToolchainLanguage,
    runtimeId: string,
  ): Promise<ToolchainRuntimeVersion>;
  abstract updateRuntime(
    orgId: string,
    language: ToolchainLanguage,
    runtimeId: string,
  ): Promise<ToolchainRuntimeUpdate>;
  abstract removeRuntime(
    orgId: string,
    language: ToolchainLanguage,
    runtimeId: string,
  ): Promise<void>;
}
