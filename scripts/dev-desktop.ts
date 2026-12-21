import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { prepareHostBinary } from './desktop-host';
import { ensureRipgrepCached } from './ripgrep';

const trimmed = (value: string | undefined): string | undefined => {
  const out = value?.trim();
  return out ? out : undefined;
};

const root = join(import.meta.dir, '..');
const devServerPort =
  trimmed(process.env.DEV_SERVER_PORT) ?? trimmed(process.env.SERVER_PORT) ?? '47473';
const devHome = resolve(
  trimmed(process.env.DEV_HARNEYSYS_HOME) ?? join(homedir(), '.harnesys-dev'),
);
const devUiPort = trimmed(process.env.DEV_UI_PORT) ?? '5173';
const hostOrigin = `http://127.0.0.1:${devServerPort}`;

let ripgrepBin: string | undefined;
try {
  ripgrepBin = await ensureRipgrepCached();
} catch (error) {
  console.warn(
    `dev:desktop: ripgrep staging failed (${error instanceof Error ? error.message : String(error)}); grep will use its fallback scanner`,
  );
}
await prepareHostBinary({ fresh: false });
const server = Bun.spawn({
  cmd: ['bun', '--watch', 'src/main.ts'],
  cwd: join(root, 'apps', 'server'),
  env: {
    ...process.env,
    SERVER_PORT: devServerPort,
    HARNESYS_HOME: devHome,
    ...(ripgrepBin === undefined ? {} : { HARNESYS_RIPGREP_BIN: ripgrepBin }),
  },
  stdout: 'inherit',
  stderr: 'inherit',
});
let hostUp = false;
for (let i = 0; i < 25; i++) {
  try {
    const res = await fetch(`${hostOrigin}/health/live`, {
      signal: AbortSignal.timeout(400),
    });
    if (res.ok) {
      hostUp = true;
      break;
    }
  } catch {
    // host is still booting
  }
  await Bun.sleep(200);
}
if (!hostUp) {
  console.error(`host did not come up on :${devServerPort} — aborting dev:desktop`);
  server.kill();
  process.exit(1);
}
const tauri = Bun.spawn({
  cmd: ['bunx', 'tauri', 'dev'],
  cwd: join(root, 'apps', 'desktop'),
  env: {
    ...process.env,
    SERVER_PORT: devServerPort,
    VITE_DEV_SERVER_PORT: devUiPort,
    CLIENT_HOST_ORIGIN: hostOrigin,
    HARNESYS_HOME: devHome,
  },
  stdout: 'inherit',
  stderr: 'inherit',
});
const stop = () => {
  tauri.kill();
  server.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
await Promise.all([server.exited, tauri.exited]);
