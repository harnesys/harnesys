import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bunTargetFor, prepareHostBinary } from './desktop-host';

const root = join(import.meta.dir, '..');
const IS_WINDOWS = process.platform === 'win32';

const SIGN_ENV_KEYS = [
    'APPLE_CERTIFICATE',
    'APPLE_CERTIFICATE_PASSWORD',
    'APPLE_SIGNING_IDENTITY',
    'APPLE_API_ISSUER',
    'APPLE_API_KEY',
] as const;

function signingEnv(): NodeJS.ProcessEnv {
    const env = { ...process.env };
    for (const key of SIGN_ENV_KEYS) {
        if (!env[key]) delete env[key];
    }
    if (!env.TAURI_SIGNING_PRIVATE_KEY) {
        const keyPath = join(root, 'keys', 'updater.key');
        if (existsSync(keyPath)) {
            const key = readFileSync(keyPath, 'utf8').trim();
            if (key) env.TAURI_SIGNING_PRIVATE_KEY = key;
        }
    }
    return env;
}

const SUPPORTED_TARGETS = [
    'aarch64-apple-darwin',
    'x86_64-apple-darwin',
    'x86_64-pc-windows-msvc',
    'aarch64-pc-windows-msvc',
    'x86_64-unknown-linux-gnu',
] as const;

type TargetPlatform = 'darwin' | 'windows' | 'linux';

function targetPlatform(rustTarget: string | undefined): TargetPlatform {
    if (rustTarget) {
        if (rustTarget.endsWith('-darwin')) {
            return 'darwin';
        }
        if (rustTarget.includes('windows')) {
            return 'windows';
        }
        if (rustTarget.includes('-linux-')) {
            return 'linux';
        }
        throw new Error(`cannot infer platform for target "${rustTarget}"`);
    }
    if (process.platform === 'darwin') {
        return 'darwin';
    }
    if (IS_WINDOWS) {
        return 'windows';
    }
    return 'linux';
}

function bundlesFor(platform: TargetPlatform): string[] {
    if (platform === 'darwin') {
        return ['dmg', 'app'];
    }
    if (platform === 'windows') {
        return ['nsis'];
    }
    return ['appimage', 'deb'];
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const i = args.indexOf('--target');
    const target = i >= 0 ? args[i + 1] : undefined;
    if (target && !bunTargetFor(target)) {
        console.error(
            `build-desktop: unsupported target "${target}" — supported: ${SUPPORTED_TARGETS.join(', ')}`,
        );
        process.exit(1);
    }
    await prepareHostBinary({ rustTarget: target });
    const env = signingEnv();
    const platform = targetPlatform(target);
    if (platform === 'darwin') {
        // Tauri passes --skip-jenkins to create-dmg when CI is set, which drops the
        // DMG background and icon layout. Release DMGs are built on GitHub Actions.
        env.TAURI_BUNDLER_DMG_IGNORE_CI = '1';
    }
    const cliArgs = ['tauri', 'build', '--bundles', ...bundlesFor(platform)];
    if (target) {
        cliArgs.push('--target', target);
    }
    if (!env.TAURI_SIGNING_PRIVATE_KEY) {
        console.warn(
            'build-desktop: TAURI_SIGNING_PRIVATE_KEY is not set and keys/updater.key was not found — building without updater artifacts (.tar.gz/.sig). Set the env var to enable auto-update bundles.',
        );
        cliArgs.push('--config', '{"bundle":{"createUpdaterArtifacts":false}}');
    }
    const res = spawnSync('bunx', cliArgs, {
        cwd: join(root, 'apps', 'desktop'),
        stdio: 'inherit',
        env,
        shell: IS_WINDOWS,
    });
    process.exit(res.status ?? 1);
}

await main();
