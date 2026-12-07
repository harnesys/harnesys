import { dirname, isAbsolute, join } from 'node:path';
import type {
  ToolchainCommandStatus,
  ToolchainShell,
  ToolchainShellKind,
} from '@harnesys/contracts';
import { expandHome, isExecutable } from './effective-path.ts';

const SHELL_CANDIDATES: Array<{ path: string; kind: ToolchainShellKind }> = [
  { path: '/bin/zsh', kind: 'zsh' },
  { path: '/usr/bin/zsh', kind: 'zsh' },
  { path: '/opt/homebrew/bin/zsh', kind: 'zsh' },
  { path: '/bin/bash', kind: 'bash' },
  { path: '/usr/bin/bash', kind: 'bash' },
  { path: '/opt/homebrew/bin/bash', kind: 'bash' },
  { path: '/bin/fish', kind: 'fish' },
  { path: '/usr/bin/fish', kind: 'fish' },
  { path: '/bin/sh', kind: 'sh' },
];

const GLOBAL_BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];

export function detectedShells(): ToolchainShell[] {
  return SHELL_CANDIDATES.filter((candidate) => isExecutable(candidate.path));
}

export function defaultShell(shells: readonly ToolchainShell[]): ToolchainShell | undefined {
  return shells.find((shell) => shell.kind === 'zsh') ?? shells[0];
}

export function resolveShellPath(
  setting: string,
  _home: string,
  envShell: string | undefined,
  shells: readonly ToolchainShell[],
): string | undefined {
  if (setting !== 'auto') {
    return setting;
  }
  if (envShell !== undefined && envShell.length > 0) {
    return envShell;
  }
  const auto = defaultShell(shells);
  return auto?.path ?? '/bin/zsh';
}

export function globalBinDirs(home: string): string[] {
  return [
    join(home, '.bun/bin'),
    join(home, '.npm-global/bin'),
    join(home, '.local/bin'),
    join(home, 'go/bin'),
    join(home, '.cargo/bin'),
    join(home, 'Library/pnpm'),
    join(home, '.local/share/pnpm'),
    join(home, '.yarn/bin'),
    join(home, '.config/yarn/global/node_modules/.bin'),
    ...GLOBAL_BIN_DIRS,
  ];
}

export function overrideDirs(overrides: Record<string, string>): string[] {
  return Object.values(overrides)
    .filter((path) => path.length > 0 && isAbsolute(path))
    .map((path) => dirname(path));
}

export function assembleDirs(input: {
  probed: string[];
  pinnedDirs: readonly string[];
  managedDirs: readonly string[];
  extraDirs: readonly string[];
  overrideDirs: readonly string[];
  home: string;
}): string[] {
  const ordered = [
    ...input.overrideDirs,
    ...input.pinnedDirs,
    ...input.probed,
    ...input.managedDirs,
    ...input.extraDirs,
  ];
  const seen = new Set<string>();
  const dirs: string[] = [];
  for (const raw of ordered) {
    const dir = expandHome(raw.trim(), input.home);
    if (dir.length === 0 || seen.has(dir)) {
      continue;
    }
    seen.add(dir);
    dirs.push(dir);
  }
  return dirs;
}

export function commandStatus(
  command: string,
  overrides: Record<string, string>,
  dirs: readonly string[],
): ToolchainCommandStatus {
  const override = overrides[command];
  if (override !== undefined && override.length > 0 && isAbsolute(override)) {
    return {
      command,
      resolvedPath: isExecutable(override) ? override : null,
      source: 'override',
    };
  }
  if (command.includes('/') || command.includes('\\')) {
    return {
      command,
      resolvedPath: isExecutable(command) ? command : null,
      source: 'path',
    };
  }
  for (const dir of dirs) {
    const candidate = join(dir, command);
    if (isExecutable(candidate)) {
      return { command, resolvedPath: candidate, source: 'path' };
    }
  }
  return { command, resolvedPath: null, source: 'missing' };
}
