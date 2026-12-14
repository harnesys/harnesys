import type { Graph } from './impact-graph.ts';

export interface PropagationOptions {
  readonly decay: number;
  readonly floor: number;
  readonly maxDepth: number;
}

export type Confidence = 'symbol' | 'import' | 'fallback';

export interface Seed {
  readonly file: string;
  readonly weight: number;
  readonly label: string;
  readonly confidence?: Confidence;
}

export interface Reach {
  readonly depth: number;
  readonly score: number;
  readonly label: string;
  readonly confidence: Confidence;
}

const unbounded: PropagationOptions = { decay: 1, floor: 0, maxDepth: Number.MAX_SAFE_INTEGER };

interface WorkItem {
  readonly file: string;
  readonly depth: number;
  readonly score: number;
  readonly label: string;
  readonly confidence: Confidence;
}

export const propagateScores = (
  graph: Graph,
  seeds: readonly Seed[],
  options: PropagationOptions = unbounded,
): Map<string, Reach> => {
  const reach = new Map<string, Reach>();
  const queue: WorkItem[] = seeds.map((seed) => ({
    file: seed.file,
    depth: 0,
    score: seed.weight,
    label: seed.label,
    confidence: seed.confidence ?? 'symbol',
  }));

  while (queue.length > 0) {
    const item = queue.shift();
    if (!item) {
      break;
    }
    const seen = reach.get(item.file);
    if (seen && seen.score >= item.score) {
      continue;
    }
    reach.set(item.file, {
      depth: item.depth,
      score: item.score,
      label: item.label,
      confidence: item.confidence,
    });
    if (item.depth >= options.maxDepth) {
      continue;
    }
    const nextScore = item.score * options.decay;
    if (nextScore < options.floor) {
      continue;
    }
    for (const importer of graph.importers.get(item.file) ?? []) {
      queue.push({
        file: importer,
        depth: item.depth + 1,
        score: nextScore,
        label: item.label,
        confidence: item.confidence,
      });
    }
  }

  return reach;
};

export const reverseClosure = (graph: Graph, start: readonly string[]): Map<string, number> => {
  const reach = propagateScores(
    graph,
    start.map((file) => ({ file, weight: 1, label: '' })),
    unbounded,
  );
  const depth = new Map<string, number>();
  for (const [file, entry] of reach) {
    depth.set(file, entry.depth);
  }
  return depth;
};

export const symbolConsumers = (graph: Graph, file: string, symbol: string | undefined) => {
  const consumers = new Set<string>();
  const visited = new Set<string>([file]);
  const queue = [file];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    for (const ref of graph.dependents.get(current) ?? []) {
      if (ref.reExport) {
        if (!visited.has(ref.importer)) {
          visited.add(ref.importer);
          queue.push(ref.importer);
        }
        continue;
      }
      if (!symbol || ref.namespace || ref.names.has(symbol)) {
        consumers.add(ref.importer);
      }
    }
  }
  return consumers;
};
