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

const port = await freePort();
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
void collect(child.stdout);
void collect(child.stderr);

try {
  const origin = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15_000;
  let healthy = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`host exited with code ${child.exitCode} before becoming healthy`);
    }
    try {
      const response = await fetch(`${origin}/health/live`, {
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) {
        healthy = true;
        break;
      }
    } catch {
      // still starting
    }
    await Bun.sleep(200);
  }
  if (!healthy) {
    throw new Error('host did not answer /health/live within 15s');
  }
  const eula = await fetch(`${origin}/api/eula`, { signal: AbortSignal.timeout(2_000) });
  if (!eula.ok) {
    throw new Error(`GET /api/eula returned HTTP ${eula.status}`);
  }
  console.log(`compiled-host: ${binary} started and answered /health/live and /api/eula`);
} catch (error) {
  console.error(`compiled-host: ${error instanceof Error ? error.message : String(error)}`);
  if (output.trim() !== '') {
    console.error(output.trim());
  }
  process.exitCode = 1;
} finally {
  child.kill();
  await Promise.race([child.exited, Bun.sleep(2_000)]);
  if (child.exitCode === null) {
    child.kill(9);
  }
  rmSync(home, { recursive: true, force: true });
}
