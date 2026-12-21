import path from 'node:path';

const locks = new Map<string, Promise<unknown>>();

export function withPathLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const result = previous.then(fn, fn);
  locks.set(key, result);
  const cleanup = (): void => {
    if (locks.get(key) === result) {
      locks.delete(key);
    }
  };
  result.then(cleanup, cleanup);
  return result;
}

function withPathLocks<T>(keys: readonly string[], fn: () => Promise<T>): Promise<T> {
  const unique = [...new Set(keys)].sort();
  const run = (index: number): Promise<T> => {
    if (index >= unique.length) {
      return fn();
    }
    return withPathLock(unique[index] ?? '', () => run(index + 1));
  };
  return run(0);
}

/**
 * Serializes same-target mutations before doing async path canonicalization.
 * The lexical key preserves invocation order; the canonical key covers aliases
 * (symlinks, relative paths) that resolve to the same file.
 */
export function withResolvedPathLock<T>(
  cwd: string,
  target: string,
  resolve: () => Promise<string>,
  fn: (absolute: string) => Promise<T>,
): Promise<T> {
  const lexical = path.resolve(cwd, target);
  return withPathLock(lexical, async () => {
    const absolute = await resolve();
    return absolute === lexical ? fn(absolute) : withPathLock(absolute, () => fn(absolute));
  });
}

export function withResolvedPathsLock<T>(
  cwd: string,
  targets: readonly string[],
  resolveAll: () => Promise<string[]>,
  fn: (absolute: string[]) => Promise<T>,
): Promise<T> {
  const lexical = targets.map((target) => path.resolve(cwd, target));
  return withPathLocks(lexical, async () => {
    const absolute = await resolveAll();
    const extra = absolute.filter((resolved) => !lexical.includes(resolved));
    return withPathLocks(extra, () => fn(absolute));
  });
}
