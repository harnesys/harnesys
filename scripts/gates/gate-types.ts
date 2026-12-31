export type InputKind = 'all' | 'non-code';

export interface InputSpec {
  readonly path: string;
  readonly kind?: InputKind;
}

export interface GateDefinition {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly command: readonly string[];
  readonly cwd?: string;
  readonly inputs: readonly InputSpec[];
  readonly optional?: boolean;
  /**
   * Heavy gates (compile/build/e2e) are queued after fast gates and run
   * exclusively across concurrent gate processes.
   */
  readonly heavy?: boolean;
  /**
   * Files whose static import closure is part of the fingerprint.
   * Used by test groups so a test group is invalidated when any module it
   * reaches changes, but not when an unrelated module changes.
   */
  readonly dependencyRoots?: readonly string[];
}

export interface GateStateEntry {
  readonly status: 'passed' | 'failed';
  readonly fingerprint: string;
  readonly dependencyFiles?: readonly string[];
  readonly durationMs: number;
  readonly finishedAt: string;
}

export interface GateStateFile {
  readonly version: number;
  readonly gates: Record<string, GateStateEntry>;
}

export interface GateCatalog {
  readonly gates: readonly GateDefinition[];
  readonly workspaceDirs: readonly string[];
}
