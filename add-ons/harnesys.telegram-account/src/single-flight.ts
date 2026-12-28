export type SingleFlight<Args extends unknown[], Result> = (...args: Args) => Promise<Result>;

export function createSingleFlight<Args extends unknown[], Result>(
  task: (...args: Args) => Promise<Result>,
): SingleFlight<Args, Result> {
  let inFlight: Promise<Result> | null = null;
  return (...args: Args): Promise<Result> => {
    if (inFlight !== null) {
      return inFlight;
    }
    const run = task(...args).finally(() => {
      inFlight = null;
    });
    inFlight = run;
    return run;
  };
}

export function createKeyedSingleFlight<Args extends unknown[], Result>(
  keyOf: (...args: Args) => string,
  task: (...args: Args) => Promise<Result>,
): SingleFlight<Args, Result> {
  const inFlight = new Map<string, Promise<Result>>();
  return (...args: Args): Promise<Result> => {
    const key = keyOf(...args);
    const existing = inFlight.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const run = task(...args).finally(() => {
      if (inFlight.get(key) === run) {
        inFlight.delete(key);
      }
    });
    inFlight.set(key, run);
    return run;
  };
}
