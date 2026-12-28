export type ShutdownSignal = 'SIGTERM' | 'SIGINT';

export interface StoppableServer {
  stop(closeActiveConnections?: boolean): Promise<void>;
}

export interface SignalTarget {
  on(signal: ShutdownSignal, listener: () => void): unknown;
  off(signal: ShutdownSignal, listener: () => void): unknown;
}

export interface GracefulShutdownOptions {
  timeoutMs?: number;
  signals?: readonly ShutdownSignal[];
  onClose?: () => void | Promise<void>;
  exit?: (code: number) => void;
  processTarget?: SignalTarget;
}

export interface GracefulShutdownHandle {
  readonly shutdown: () => Promise<void>;
  readonly dispose: () => void;
}

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;
const DEFAULT_SIGNALS: readonly ShutdownSignal[] = ['SIGTERM', 'SIGINT'];

function cancellableDelay(ms: number): { promise: Promise<void>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return {
    promise,
    cancel: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    },
  };
}

export async function stopServerGracefully(
  server: StoppableServer,
  timeoutMs: number = DEFAULT_SHUTDOWN_TIMEOUT_MS,
  onClose?: () => void | Promise<void>,
): Promise<void> {
  let drained = false;
  const stopping = Promise.resolve()
    .then(() => server.stop())
    .then(
      () => {
        drained = true;
      },
      () => {
        drained = true;
      },
    );

  if (onClose !== undefined) {
    try {
      await onClose();
    } catch {
      // Best-effort cleanup of active connections during shutdown.
    }
  }

  const delay = cancellableDelay(timeoutMs);
  await Promise.race([stopping, delay.promise]);
  delay.cancel();

  if (!drained) {
    try {
      await server.stop(true);
    } catch {
      // Ignore errors from forced close during shutdown.
    }
  }
}

export function registerGracefulShutdown(
  server: StoppableServer,
  options: GracefulShutdownOptions = {},
): GracefulShutdownHandle {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const signals = options.signals ?? DEFAULT_SIGNALS;
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const target: SignalTarget = options.processTarget ?? process;

  let shutdownPromise: Promise<void> | null = null;
  const listeners: Array<{ signal: ShutdownSignal; listener: () => void }> = [];

  const shutdown = (): Promise<void> => {
    if (shutdownPromise !== null) {
      return shutdownPromise;
    }
    shutdownPromise = (async () => {
      await stopServerGracefully(server, timeoutMs, options.onClose);
      exit(0);
    })();
    return shutdownPromise;
  };

  for (const signal of signals) {
    const listener = (): void => {
      void shutdown();
    };
    target.on(signal, listener);
    listeners.push({ signal, listener });
  }

  const dispose = (): void => {
    while (listeners.length > 0) {
      const entry = listeners.pop();
      if (entry !== undefined) {
        target.off(entry.signal, entry.listener);
      }
    }
  };

  return { shutdown, dispose };
}
