import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = join(import.meta.dir, '..');
const binary = resolve(
  root,
  process.argv[2] ?? join('build', process.platform === 'win32' ? 'harnesys-host.exe' : 'harnesys-host'),
);

if (!existsSync(binary)) {
  console.error(`compiled-host: binary not found at ${binary}`);
  process.exit(1);
}

async function freePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

const timeoutMs = Number(process.env.COMPILED_HOST_TIMEOUT_MS ?? 60_000);
const startTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 60_000;

type HostProcess = ReturnType<typeof Bun.spawn>;
interface StartedHost {
  child: HostProcess;
  home: string;
  settledOutput: () => Promise<string>;
}

async function startHost(port: number): Promise<StartedHost> {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-compiled-host-'));
  const child = Bun.spawn([binary], {
    env: {
      ...process.env,
      SERVER_HOST: '127.0.0.1',
      SERVER_PORT: String(port),
      HARNESYS_HOME: home,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  let output = '';
  const collect = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      output += decoder.decode(chunk, { stream: true });
    }
  };
  const stdout = collect(child.stdout);
  const stderr = collect(child.stderr);
  return {
    child,
    home,
    async settledOutput(): Promise<string> {
      await Promise.race([Promise.allSettled([stdout, stderr]), Bun.sleep(500)]);
      return output;
    },
  };
}

async function stopHost(host: StartedHost): Promise<void> {
  const { child, home } = host;
  child.kill();
  await Promise.race([child.exited, Bun.sleep(2_000)]);
  if (child.exitCode === null) {
    child.kill(9);
    await Promise.race([child.exited, Bun.sleep(1_000)]);
  }
  rmSync(home, { recursive: true, force: true });
}

async function healthy(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health/live`, {
      signal: AbortSignal.timeout(500),
    });
    return response.ok;
  } catch {
    return false;
  }
}

const port = await freePort();
const host = await startHost(port);

try {
  const deadline = Date.now() + startTimeout;
  let ready = false;
  while (Date.now() < deadline) {
    if (host.child.exitCode !== null) {
      const detail = await host.settledOutput();
      throw new Error(
        `host exited with code ${host.child.exitCode} before becoming healthy${detail.trim() ? `\n${detail.trim()}` : ''}`,
      );
    }
    if (await healthy(port)) {
      ready = true;
      break;
    }
    await Bun.sleep(100);
  }
  if (!ready) {
    const detail = await host.settledOutput();
    throw new Error(
      `host did not answer /health/live within ${Math.round(startTimeout / 1000)}s` +
        (detail.trim() ? `\n${detail.trim()}` : ''),
    );
  }
  const eula = await fetch(`http://127.0.0.1:${port}/api/eula`, {
    signal: AbortSignal.timeout(2_000),
  });
  if (!eula.ok) {
    throw new Error(`GET /api/eula returned HTTP ${eula.status}`);
  }
  console.log(`compiled-host: ${binary} started and answered /health/live and /api/eula`);
} catch (error) {
  console.error(`compiled-host: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await stopHost(host);
}
