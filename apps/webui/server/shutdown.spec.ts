import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  registerGracefulShutdown,
  type ShutdownSignal,
  type SignalTarget,
  type StoppableServer,
} from './shutdown.ts';

class FakeSignalTarget implements SignalTarget {
  private readonly handlers = new Map<ShutdownSignal, Set<() => void>>();

  on(signal: ShutdownSignal, listener: () => void): this {
    const set = this.handlers.get(signal) ?? new Set<() => void>();
    set.add(listener);
    this.handlers.set(signal, set);
    return this;
  }

  off(signal: ShutdownSignal, listener: () => void): this {
    this.handlers.get(signal)?.delete(listener);
    return this;
  }

  emit(signal: ShutdownSignal): void {
    for (const listener of [...(this.handlers.get(signal) ?? [])]) {
      listener();
    }
  }

  listenerCount(signal: ShutdownSignal): number {
    return this.handlers.get(signal)?.size ?? 0;
  }
}

async function allocateFreePort(): Promise<number> {
  const probe = Bun.serve({
    port: 0,
    fetch() {
      return new Response('ok');
    },
  });
  const port = probe.port ?? 0;
  await probe.stop(true);
  if (port === 0) {
    throw new Error('failed to allocate an ephemeral port');
  }
  return port;
}

async function waitForHealthz(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (response.status === 200) {
        return;
      }
    } catch {
      // Server not listening yet.
    }
    await Bun.sleep(25);
  }
  throw new Error(`webui server on port ${port} did not become healthy within ${timeoutMs}ms`);
}

describe('webui server graceful shutdown', () => {
  test('drains server, runs onClose, exits 0, and ignores duplicate signals', async () => {
    const target = new FakeSignalTarget();
    const stopCalls: Array<boolean | undefined> = [];
    const exitCodes: number[] = [];
    let onCloseCount = 0;
    let releaseStop = (): void => {};

    const server: StoppableServer = {
      stop(closeActiveConnections?: boolean): Promise<void> {
        stopCalls.push(closeActiveConnections);
        return new Promise<void>((resolveStop) => {
          releaseStop = resolveStop;
        });
      },
    };

    const handle = registerGracefulShutdown(server, {
      processTarget: target,
      timeoutMs: 1_000,
      onClose: () => {
        onCloseCount += 1;
      },
      exit: (code) => {
        exitCodes.push(code);
      },
    });

    expect(target.listenerCount('SIGTERM')).toBe(1);
    expect(target.listenerCount('SIGINT')).toBe(1);

    target.emit('SIGTERM');
    // Duplicate signals while draining must stay handled and not trigger a second stop/exit.
    target.emit('SIGTERM');
    target.emit('SIGINT');

    await Promise.resolve();
    expect(stopCalls).toEqual([undefined]);
    expect(onCloseCount).toBe(1);
    expect(exitCodes).toEqual([]);

    releaseStop();
    await handle.shutdown();

    expect(stopCalls).toEqual([undefined]);
    expect(onCloseCount).toBe(1);
    expect(exitCodes).toEqual([0]);

    handle.dispose();
    expect(target.listenerCount('SIGTERM')).toBe(0);
    expect(target.listenerCount('SIGINT')).toBe(0);
  });

  test('forces server.stop(true) when graceful drain exceeds timeout', async () => {
    const target = new FakeSignalTarget();
    const stopCalls: Array<boolean | undefined> = [];
    const exitCodes: number[] = [];

    const server: StoppableServer = {
      stop(closeActiveConnections?: boolean): Promise<void> {
        stopCalls.push(closeActiveConnections);
        if (closeActiveConnections === true) {
          return Promise.resolve();
        }
        return new Promise<void>(() => {
          // Never resolves to simulate hung keep-alive/WS connections.
        });
      },
    };

    const handle = registerGracefulShutdown(server, {
      processTarget: target,
      timeoutMs: 25,
      exit: (code) => {
        exitCodes.push(code);
      },
    });

    target.emit('SIGINT');
    await handle.shutdown();

    expect(stopCalls).toEqual([undefined, true]);
    expect(exitCodes).toEqual([0]);
    handle.dispose();
  });

  test('real webui server subprocess exits cleanly with code 0 on SIGTERM', async () => {
    const port = await allocateFreePort();
    const entry = resolve(import.meta.dir, 'index.ts');
    const proc = Bun.spawn([process.execPath, entry], {
      env: {
        ...process.env,
        HARNESYS_WEB_PORT: String(port),
      },
      stdout: 'ignore',
      stderr: 'pipe',
    });

    try {
      await waitForHealthz(port, 5_000);
      proc.kill('SIGTERM');
      const exitCode = await Promise.race([
        proc.exited,
        Bun.sleep(5_000).then(() => {
          proc.kill('SIGKILL');
          return -1;
        }),
      ]);
      expect(exitCode).toBe(0);
    } finally {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
        await proc.exited;
      }
    }
  });
});
