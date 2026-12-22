import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const resolveRepoRoot = () => {
  const result = Bun.spawnSync(['git', 'rev-parse', '--show-toplevel'], { cwd: process.cwd() });
  if (result.exitCode === 0) {
    const root = result.stdout.toString().trim();
    if (root.length > 0) {
      return root;
    }
  }
  return resolve(import.meta.dir, '../..');
};

export const repoRoot = resolveRepoRoot();

const skippedDirs = new Set([
  'node_modules',
  'dist',
  'out',
  'build',
  'coverage',
  'temp',
  'tmp',
  '.git',
  '.turbo',
  '.next',
  '.cache',
]);

export const toRepoPath = (abs: string, root: string = repoRoot) =>
  relative(root, abs).split(sep).join('/');

export interface WalkOptions {
  readonly include?: (name: string) => boolean;
  readonly root?: string;
}

export const walk = (absDir: string, onFile: (path: string) => void, options: WalkOptions = {}) => {
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skippedDirs.has(entry.name) && !entry.name.startsWith('.')) {
        walk(join(absDir, entry.name), onFile, options);
      }
      continue;
    }
    if (options.include && !options.include(entry.name)) {
      continue;
    }
    onFile(toRepoPath(join(absDir, entry.name), options.root));
  }
};

export const isSourceFile = (name: string) => /\.tsx?$/.test(name) && !name.endsWith('.d.ts');

export const collectFiles = (absRoot: string, out: string[]) => {
  walk(absRoot, (path) => out.push(path), { include: isSourceFile });
};

export const scopeArgs = (argv: readonly string[]): string[] => {
  const scopes: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--scope' && argv[index + 1]) {
      scopes.push(argv[index + 1] as string);
    }
  }
  return scopes;
};

export const positionalArgs = (argv: readonly string[]): string[] => {
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index] as string;
    if (value === '--scope') {
      index += 1;
      continue;
    }
    if (value.startsWith('--')) {
      continue;
    }
    positional.push(value);
  }
  return positional;
};

export const scopeRoots = (scopes: readonly string[]): string[] => {
  if (scopes.length === 0) {
    return [repoRoot];
  }
  return scopes.map((scope) => resolve(repoRoot, scope));
};

export const collectScopedFiles = (scopes: readonly string[], out: string[]) => {
  for (const root of scopeRoots(scopes)) {
    collectFiles(root, out);
  }
};

export const scopeLabel = (scopes: readonly string[]) =>
  scopes.length === 0 ? '<repo>' : scopes.join(', ');

export const inScope = (path: string, scopes: readonly string[]) => {
  if (scopes.length === 0) {
    return true;
  }
  return scopes.some((scope) => path === scope || path.startsWith(`${scope.replace(/\/$/, '')}/`));
};

export const candidatesFor = (base: string) => [
  base,
  `${base}.ts`,
  `${base}.tsx`,
  join(base, 'index.ts'),
  join(base, 'index.tsx'),
];

export interface AliasRule {
  readonly scopeDir: string;
  readonly prefix: string;
  readonly suffix: string;
  readonly targetPrefix: string;
  readonly targetSuffix: string;
  readonly baseDir: string;
}

export const loadAliasRules = (root: string = repoRoot): AliasRule[] => {
  const rules: AliasRule[] = [];
  const configs: string[] = [];
  walk(root, (path) => configs.push(path), {
    include: (name) => name.startsWith('tsconfig') && name.endsWith('.json'),
    root,
  });

  for (const configPath of configs) {
    const absolute = join(root, configPath);
    const packageDir = dirname(absolute);
    const read = ts.readConfigFile(absolute, ts.sys.readFile);
    if (read.error) {
      continue;
    }
    const rawConfig: unknown = { ...read.config, files: [], include: [], exclude: [], references: [] };
    const parsed = ts.parseJsonConfigFileContent(rawConfig, ts.sys, packageDir, undefined, absolute);
    const compilerOptions: ts.CompilerOptions = parsed.options;
    const paths: Record<string, string[]> = compilerOptions.paths ?? {};
    const baseUrl: string | undefined = compilerOptions.baseUrl;
    const basePathCandidate: unknown = compilerOptions.pathsBasePath;
    const pathsBasePath = typeof basePathCandidate === 'string' ? basePathCandidate : undefined;
    const baseDir = baseUrl ?? pathsBasePath ?? packageDir;

    for (const [pattern, targets] of Object.entries(paths)) {
      const star = pattern.indexOf('*');
      for (const target of targets) {
        const targetStar = target.indexOf('*');
        rules.push({
          scopeDir: toRepoPath(packageDir, root),
          prefix: star === -1 ? pattern : pattern.slice(0, star),
          suffix: star === -1 ? '' : pattern.slice(star + 1),
          targetPrefix: targetStar === -1 ? target : target.slice(0, targetStar),
          targetSuffix: targetStar === -1 ? '' : target.slice(targetStar + 1),
          baseDir,
        });
      }
    }
  }
  return rules;
};

export interface WorkspacePackage {
  readonly name: string;
  readonly dir: string;
  readonly entries: readonly string[];
}

export const loadWorkspacePackages = (root: string = repoRoot): WorkspacePackage[] => {
  const packages: WorkspacePackage[] = [];
  const manifests: string[] = [];
  walk(root, (path) => manifests.push(path), {
    include: (name) => name === 'package.json',
    root,
  });

  for (const manifest of manifests) {
    const absolute = join(root, manifest);
    const dir = dirname(absolute);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(absolute, 'utf8'));
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      continue;
    }
    const record = parsed as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name : undefined;
    if (!name) {
      continue;
    }
    const entries: string[] = [];
    for (const field of ['module', 'main', 'types', 'typings']) {
      const value = record[field];
      if (typeof value === 'string') {
        entries.push(toRepoPath(resolve(dir, value), root));
      }
    }
    const exportsField = record.exports;
    if (typeof exportsField === 'object' && exportsField !== null) {
      for (const value of Object.values(exportsField)) {
        if (typeof value === 'string') {
          entries.push(toRepoPath(resolve(dir, value), root));
        }
      }
    }
    entries.push(
      toRepoPath(join(dir, 'src/index.ts'), root),
      toRepoPath(join(dir, 'index.ts'), root),
    );
    packages.push({ name, dir: toRepoPath(dir, root), entries });
  }
  return packages;
};

export const resolveAlias = (
  file: string,
  spec: string,
  rules: readonly AliasRule[],
): string | undefined => {
  for (const rule of rules) {
    if (!file.startsWith(rule.scopeDir) || spec.length < rule.prefix.length + rule.suffix.length) {
      continue;
    }
    if (!spec.startsWith(rule.prefix) || !spec.endsWith(rule.suffix)) {
      continue;
    }
    const inner = spec.slice(rule.prefix.length, spec.length - rule.suffix.length);
    return join(rule.baseDir, `${rule.targetPrefix}${inner}${rule.targetSuffix}`);
  }
  return undefined;
};
