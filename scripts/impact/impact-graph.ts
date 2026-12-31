import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import {
  type AliasRule,
  candidatesFor,
  repoRoot,
  resolveAlias,
  toRepoPath,
  type WorkspacePackage,
} from './impact-workspace.ts';

export interface ImportEdge {
  readonly target: string;
  readonly names: ReadonlySet<string>;
  readonly namespace: boolean;
  readonly reExport: boolean;
}

export interface DependencyRef {
  readonly importer: string;
  readonly names: ReadonlySet<string>;
  readonly namespace: boolean;
  readonly reExport: boolean;
}

export interface ModuleInfo {
  readonly imports: readonly ImportEdge[];
  readonly heritage: readonly string[];
  readonly exports: ReadonlySet<string>;
  readonly unresolved: number;
}

export interface Graph {
  readonly modules: ReadonlyMap<string, ModuleInfo>;
  readonly importers: ReadonlyMap<string, Set<string>>;
  readonly dependents: ReadonlyMap<string, readonly DependencyRef[]>;
  readonly diEdges: number;
  readonly diUnresolved: number;
  readonly unresolvedSpecifiers: number;
}

const collectHeritage = (node: ts.ClassDeclaration, out: string[]) => {
  for (const clause of node.heritageClauses ?? []) {
    for (const type of clause.types) {
      if (ts.isIdentifier(type.expression)) {
        out.push(type.expression.text);
      }
    }
  }
};

export const isExportedNode = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);

const collectExportNames = (statement: ts.Statement, out: Set<string>) => {
  if (ts.isExportDeclaration(statement)) {
    if (statement.moduleSpecifier) {
      return;
    }
    if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        out.add(element.name.text);
      }
    }
    return;
  }
  if (!isExportedNode(statement)) {
    return;
  }
  if (
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement)
  ) {
    if (statement.name) {
      out.add(statement.name.text);
    } else {
      out.add('default');
    }
    return;
  }
  if (ts.isVariableStatement(statement)) {
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) {
        out.add(declaration.name.text);
      }
    }
  }
};

export type SpecifierResolver = (file: string, spec: string) => string | undefined;

const firstExisting = (candidate: string, fileSet: ReadonlySet<string>, root: string) => {
  for (const option of candidatesFor(candidate)) {
    const repoPath = toRepoPath(option, root);
    if (fileSet.has(repoPath)) {
      return repoPath;
    }
  }
  return undefined;
};

export const createSpecifierResolver = (
  fileSet: ReadonlySet<string>,
  aliasRules: readonly AliasRule[],
  packages: readonly WorkspacePackage[] = [],
  root: string = repoRoot,
): SpecifierResolver => {
  return (file, spec) => {
    if (spec.startsWith('.')) {
      return firstExisting(resolve(root, dirname(file), spec), fileSet, root);
    }
    for (const pkg of packages) {
      if (spec === pkg.name) {
        for (const entry of pkg.entries) {
          if (fileSet.has(entry)) {
            return entry;
          }
        }
      }
      if (spec.startsWith(`${pkg.name}/`)) {
        const rest = spec.slice(pkg.name.length + 1);
        const found = firstExisting(resolve(root, pkg.dir, rest), fileSet, root);
        if (found) {
          return found;
        }
      }
    }
    const aliased = resolveAlias(file, spec, aliasRules);
    return aliased ? firstExisting(aliased, fileSet, root) : undefined;
  };
};

const parseModule = (
  file: string,
  text: string,
  resolveTarget: (spec: string) => string | undefined,
): ModuleInfo => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const imports: ImportEdge[] = [];
  const heritage: string[] = [];
  const exports = new Set<string>();
  let unresolved = 0;

  const pushEdge = (node: ts.ImportDeclaration | ts.ExportDeclaration) => {
    const spec = node.moduleSpecifier;
    if (!spec || !ts.isStringLiteral(spec)) {
      return;
    }
    const target = resolveTarget(spec.text);
    if (!target) {
      if (spec.text.startsWith('.')) {
        unresolved += 1;
      }
      return;
    }
    const names = new Set<string>();
    let namespace = false;
    let reExport = false;
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.name) {
        names.add(clause.name.text);
      }
      const bindings = clause?.namedBindings;
      if (bindings) {
        if (ts.isNamespaceImport(bindings)) {
          namespace = true;
        } else {
          for (const element of bindings.elements) {
            names.add((element.propertyName ?? element.name).text);
          }
        }
      }
    } else {
      reExport = true;
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const element of node.exportClause.elements) {
          names.add((element.propertyName ?? element.name).text);
        }
      } else {
        namespace = true;
      }
    }
    imports.push({ target, names, namespace, reExport });
  };

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
      pushEdge(statement);
    } else if (ts.isClassDeclaration(statement)) {
      collectHeritage(statement, heritage);
    }
    collectExportNames(statement, exports);
  }

  return { imports, heritage, exports, unresolved };
};

interface ProviderPair {
  readonly token: string;
  readonly adapter: string;
}

const collectProviders = (source: ts.SourceFile): ProviderPair[] => {
  const pairs: ProviderPair[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      let token: string | undefined;
      let adapter: string | undefined;
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) {
          continue;
        }
        if (!ts.isIdentifier(property.initializer)) {
          continue;
        }
        if (property.name.text === 'provide') {
          token = property.initializer.text;
        } else if (property.name.text === 'useClass') {
          adapter = property.initializer.text;
        }
      }
      if (token && adapter) {
        pairs.push({ token, adapter });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return pairs;
};

const mapValue = <T>(map: Map<string, Set<T>>, key: string): Set<T> => {
  const existing = map.get(key);
  if (existing) {
    return existing;
  }
  const created = new Set<T>();
  map.set(key, created);
  return created;
};

export interface GraphInput {
  readonly files: readonly string[];
  readonly aliasRules: readonly AliasRule[];
  readonly packages?: readonly WorkspacePackage[];
  readonly root?: string;
  readonly read: (file: string) => string | undefined;
  readonly version?: (file: string) => string | undefined;
  readonly parseCache?: Map<string, ModuleInfo>;
}

export const buildGraph = (input: GraphInput): Graph => {
  const files = input.files;
  const fileSet = new Set(files);
  const resolveFor = createSpecifierResolver(
    fileSet,
    input.aliasRules,
    input.packages ?? [],
    input.root,
  );
  const modules = new Map<string, ModuleInfo>();
  const importers = new Map<string, Set<string>>();
  const dependents = new Map<string, DependencyRef[]>();
  let unresolvedSpecifiers = 0;

  const addDependent = (target: string, ref: DependencyRef) => {
    const existing = dependents.get(target);
    if (existing) {
      existing.push(ref);
      return;
    }
    dependents.set(target, [ref]);
  };

  const parseCached = (file: string): ModuleInfo => {
    const version = input.version?.(file);
    const key = version === undefined ? undefined : `${file}#${version}`;
    if (key && input.parseCache) {
      const cached = input.parseCache.get(key);
      if (cached) {
        return cached;
      }
    }
    const parsed = parseModule(file, input.read(file) ?? '', (spec) => resolveFor(file, spec));
    if (key && input.parseCache) {
      input.parseCache.set(key, parsed);
    }
    return parsed;
  };

  for (const file of files) {
    const info = parseCached(file);
    modules.set(file, info);
    unresolvedSpecifiers += info.unresolved;
    for (const edge of info.imports) {
      mapValue(importers, edge.target).add(file);
      addDependent(edge.target, {
        importer: file,
        names: edge.names,
        namespace: edge.namespace,
        reExport: edge.reExport,
      });
    }
  }

  let diEdges = 0;
  let diUnresolved = 0;
  for (const [file, info] of modules) {
    if (!file.endsWith('.module.ts')) {
      continue;
    }
    const text = input.read(file) ?? '';
    const pairs = collectProviders(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false));
    for (const pair of pairs) {
      const tokenFile = info.imports.find((edge) => edge.names.has(pair.token))?.target;
      const adapterFile = info.imports.find((edge) => edge.names.has(pair.adapter))?.target;
      if (!tokenFile || !adapterFile) {
        diUnresolved += 1;
        continue;
      }
      for (const consumer of importers.get(tokenFile) ?? []) {
        if (consumer !== file) {
          mapValue(importers, adapterFile).add(consumer);
          diEdges += 1;
        }
      }
    }
  }

  return { modules, importers, dependents, diEdges, diUnresolved, unresolvedSpecifiers };
};
