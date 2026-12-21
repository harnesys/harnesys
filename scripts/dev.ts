import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { ensureRipgrepCached } from './ripgrep';

const trimmed = (value: string | undefined): string | undefined => {
  const out = value?.trim();
  return out ? out : undefined;
};

// Single source of truth for the API port is SERVER_PORT (root .env →
// application.yml). DEV_SERVER_PORT is an optional dev-stand-only override.
const DEV_SERVER_PORT = trimmed(process.env.DEV_SERVER_PORT) ?? trimmed(process.env.SERVER_PORT) ?? '47473';
const DEV_HOME =
  resolve(trimmed(process.env.DEV_HARNEYSYS_HOME) ?? join(homedir(), '.harnesys-dev'));
const DEV_UI_PORT = trimmed(process.env.DEV_UI_PORT) ?? '5173';
const DEV_UI_HOST = trimmed(process.env.DEV_UI_HOST);
const root = join(import.meta.dir, '..');

// Builtin add-ons are scanned from add-ons/ (manifest) while their runtime
// entry is dist/index.js; a stale bundle makes the host fail the handshake
// with `AddonHandlersMismatchError`. Build them before the server starts.
const addonBuild = Bun.spawnSync(['bun', 'run', 'scripts/addon-build.ts'], {
  cwd: root,
  stdout: 'inherit',
  stderr: 'inherit',
});
if (addonBuild.exitCode !== 0) {
  console.error('dev: builtin add-on build failed; not starting the dev stand');
  process.exit(addonBuild.exitCode ?? 1);
}

let ripgrepBin: string | undefined;
try {
  ripgrepBin = await ensureRipgrepCached();
} catch (error) {
  console.warn(
    `dev: ripgrep staging failed (${error instanceof Error ? error.message : String(error)}); grep will use its fallback scanner`,
  );
}
const ui = Bun.spawn({
  cmd: ['bunx', 'vite', ...(DEV_UI_HOST ? ['--host', DEV_UI_HOST] : [])],
  cwd: join(root, 'apps', 'webui'),
  env: {
    ...process.env,
    SERVER_PORT: DEV_SERVER_PORT,
    VITE_DEV_SERVER_PORT: DEV_UI_PORT,
  },
  stdout: 'inherit',
  stderr: 'inherit',
});
const server = Bun.spawn({
  cmd: ['bun', '--watch', 'src/main.ts'],
  cwd: join(root, 'apps', 'server'),
  env: {
    ...process.env,
    SERVER_PORT: DEV_SERVER_PORT,
    HARNESYS_HOME: DEV_HOME,
    ...(ripgrepBin === undefined ? {} : { HARNESYS_RIPGREP_BIN: ripgrepBin }),
  },
  stdout: 'inherit',
  stderr: 'inherit',
});
const stop = () => {
  ui.kill();
  server.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
await Promise.all([ui.exited, server.exited]);
