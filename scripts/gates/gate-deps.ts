import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { createSpecifierResolver } from '../impact/impact-graph.ts';
import { loadAliasRules, loadWorkspacePackages } from '../impact/impact-workspace.ts';

export interface DependencyResolver {
  closure(roots: readonly string[]): string[];
}

/**
 * Static forward import closure for test fingerprints.
 *
 * Uses TypeScript's fast pre-processor instead of building the full impact
 * graph: we only need to know which modules a test reaches, not symbol-level
 * propagation.
 */
export const createDependencyResolver = (
  root: string,
  allFiles: readonly string[],
): DependencyResolver => {
  const codeFiles = allFiles.filter((file) => /\.(ts|tsx)$/.test(file) && !file.endsWith('.d.ts'));
  const fileSet = new Set(codeFiles);
  const resolve = createSpecifierResolver(fileSet, loadAliasRules(), loadWorkspacePackages());
  const importCache = new Map<string, readonly string[]>();

  const readImports = (file: string): readonly string[] => {
    const cached = importCache.get(file);
    if (cached !== undefined) {
      return cached;
    }
    let text: string;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      importCache.set(file, []);
      return [];
    }
    const preprocessed = ts.preProcessFile(text, true, true);
    const targets = new Set<string>();
    for (const imported of preprocessed.importedFiles) {
      const target = resolve(file, imported.fileName);
      if (target !== undefined) {
        targets.add(target);
      }
    }
    for (const reference of preprocessed.referencedFiles) {
      const target = resolve(file, reference.fileName);
      if (target !== undefined) {
        targets.add(target);
      }
    }
    const result = [...targets].sort();
    importCache.set(file, result);
    return result;
  };

  return {
    closure(roots) {
      const visited = new Set<string>();
      const queue = [...roots];
      while (queue.length > 0) {
        const file = queue.pop();
        if (file === undefined || visited.has(file)) {
          continue;
        }
        visited.add(file);
        for (const dependency of readImports(file)) {
          if (!visited.has(dependency)) {
            queue.push(dependency);
          }
        }
      }
      return [...visited].sort();
    },
  };
};
