import type { DeclChange } from './impact-classify.ts';
import type { Graph } from './impact-graph.ts';
import { type Seed, symbolConsumers } from './impact-propagate.ts';
import { collectReferences, type DeclReferences } from './impact-refs.ts';

export const importOnlyFactor = 0.35;
export const internalFactor = 0.5;

export type ReferenceLevel = 'symbol' | 'module' | undefined;

export interface SeedFactory {
  readonly seedsFor: (graph: Graph, file: string, change: DeclChange) => Seed[];
  readonly referenceVia: (graph: Graph, consumer: string, target: string, symbol: string) => string | undefined;
  readonly parsedFiles: () => number;
}

const createReExportCache = (graph: Graph) => {
  const cache = new Map<string, boolean>();

  const reExportsFrom = (module: string, target: string, symbol: string, seen: Set<string>): boolean => {
    if (seen.has(module)) {
      return false;
    }
    seen.add(module);
    const info = graph.modules.get(module);
    if (!info) {
      return false;
    }
    for (const edge of info.imports) {
      if (!edge.reExport) {
        continue;
      }
      if (edge.target === target && (edge.namespace || edge.names.has(symbol))) {
        return true;
      }
      if (reExportsFrom(edge.target, target, symbol, seen)) {
        return true;
      }
    }
    return false;
  };

  return (module: string, target: string, symbol: string) => {
    const key = `${module}|${target}|${symbol}`;
    const cached = cache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const result = reExportsFrom(module, target, symbol, new Set());
    cache.set(key, result);
    return result;
  };
};

export const createSeedFactory = (
  resolve: (file: string, spec: string) => string | undefined,
  read: (file: string) => string | undefined,
): SeedFactory => {
  const cache = new Map<string, DeclReferences[]>();
  let reExports: ReturnType<typeof createReExportCache> | undefined;

  const referencesOf = (file: string): DeclReferences[] => {
    const cached = cache.get(file);
    if (cached) {
      return cached;
    }
    const text = read(file);
    const parsed = text === undefined ? [] : collectReferences(file, text, (spec) => resolve(file, spec));
    cache.set(file, parsed);
    return parsed;
  };

  const referenceLevel = (graph: Graph, candidate: string, target: string, root: string): ReferenceLevel => {
    let touchesTarget = false;
    if (!reExports) {
      reExports = createReExportCache(graph);
    }
    const checkReExport = reExports;
    for (const decl of referencesOf(candidate)) {
      for (const ref of decl.refs) {
        if (ref.module === target) {
          touchesTarget = true;
        }
        if (ref.symbol !== root && ref.symbol !== '*') {
          continue;
        }
        if (ref.module === target) {
          return 'symbol';
        }
        if (ref.module !== undefined && checkReExport(ref.module, target, root)) {
          return 'symbol';
        }
      }
    }
    return touchesTarget ? 'module' : undefined;
  };

  const referenceVia = (graph: Graph, candidate: string, target: string, root: string) => {
    if (!reExports) {
      reExports = createReExportCache(graph);
    }
    const checkReExport = reExports;
    for (const decl of referencesOf(candidate)) {
      const hit = decl.refs.find((ref) => {
        if (ref.symbol !== root && ref.symbol !== '*') {
          return false;
        }
        if (ref.module === target) {
          return true;
        }
        return ref.module !== undefined && checkReExport(ref.module, target, root);
      });
      if (hit) {
        return decl.path;
      }
    }
    return undefined;
  };

  const seedsFor = (graph: Graph, file: string, change: DeclChange): Seed[] => {
    const label = `${change.member} (${change.kind})`;
    if (!change.symbol) {
      return [{ file, weight: change.weight, label, confidence: 'fallback' }];
    }
    const exported = graph.modules.get(file)?.exports.has(change.symbol) ?? false;
    if (!exported) {
      return [];
    }
    const consumers = symbolConsumers(graph, file, change.symbol);
    if (consumers.size === 0) {
      return [
        {
          file,
          weight: change.weight,
          label: `${label} ${exported ? 'no consumers' : 'internal'}`,
          confidence: 'fallback',
        },
      ];
    }
    const seeds: Seed[] = [];
  for (const consumer of consumers) {
    const level = referenceLevel(graph, consumer, file, change.symbol ?? '');
    if (level === 'symbol') {
      seeds.push({
        file: consumer,
        weight: change.weight,
        label: `${label} via reference`,
        confidence: 'symbol',
      });
    } else if (level === 'module') {
      seeds.push({
        file: consumer,
        weight: change.weight * importOnlyFactor,
        label: `${label} import only`,
        confidence: 'import',
      });
    }
  }
  return seeds;
  };

  return { seedsFor, referenceVia, parsedFiles: () => cache.size };
};
