import { execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ripgrepTargetForRust, stageRipgrepBinary } from './ripgrep';
const root = join(import.meta.dir, '..');
const IS_WINDOWS = process.platform === 'win32';
function targetTriple(): string {
    try {
        return execSync('rustc --print host-tuple', { encoding: 'utf8' }).trim();
    }
    catch {
        const out = execSync('rustc -vV', { encoding: 'utf8' });
        const m = out.match(/^host:\s*(.+)$/m);
        if (!m) {
            throw new Error('cannot detect rust host triple');
        }
        return m[1];
    }
}
function stageSidecar(source: string, dest: string): void {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(source, dest);
    if (!IS_WINDOWS) {
        execSync(`chmod 755 '${dest}'`);
    }
}
function buildHostWithAssets(command: string): void {
    execSync(command, { cwd: root, stdio: 'inherit' });
    rmSync(join(root, 'build', 'assets'), { recursive: true, force: true });
    cpSync(join(root, 'apps', 'server', 'assets'), join(root, 'build', 'assets'), {
        recursive: true,
    });
    execSync('bun run addon:build', { cwd: root, stdio: 'inherit' });
    execSync('bun run addon:payload', { cwd: root, stdio: 'inherit' });
}
function findBuiltBinary(base: string): string | undefined {
    const exe = `${base}.exe`;
    if (existsSync(exe)) {
        return exe;
    }
    if (existsSync(base)) {
        return base;
    }
    return undefined;
}
function resolveBuiltBinary(base: string): string {
    const found = findBuiltBinary(base);
    if (!found) {
        throw new Error(`built host binary not found at ${base}`);
    }
    return found;
}

const RUST_TO_BUN: Record<string, string> = {
    'aarch64-apple-darwin': 'bun-darwin-arm64',
    'x86_64-apple-darwin': 'bun-darwin-x64',
    'x86_64-pc-windows-msvc': 'bun-windows-x64',
    'aarch64-pc-windows-msvc': 'bun-windows-arm64',
    'x86_64-unknown-linux-gnu': 'bun-linux-x64',
};

export function bunTargetFor(rustTarget: string): string | undefined {
    return RUST_TO_BUN[rustTarget];
}

export async function prepareHostBinary({
    fresh = true,
    rustTarget,
}: {
    fresh?: boolean;
    rustTarget?: string;
} = {}): Promise<void> {
    const dir = join(root, 'apps', 'desktop', 'src-tauri', 'binaries');
    const triple = rustTarget ?? targetTriple();
    const isWindowsTarget = rustTarget ? rustTarget.includes('windows') : IS_WINDOWS;
    const exe = isWindowsTarget ? '.exe' : '';
    const dest = join(dir, `harnesys-host-${triple}${exe}`);
    const rgDest = join(dir, `harnesys-rg-${triple}${exe}`);
    const rgTarget = ripgrepTargetForRust(triple);
    if (!fresh) {
        if (existsSync(dest)) {
            await stageRipgrepBinary({ outFile: rgDest, target: rgTarget });
            return;
        }
        const built = findBuiltBinary(join(root, 'build', 'harnesys-host'));
        if (built) {
            stageSidecar(built, dest);
            await stageRipgrepBinary({ outFile: rgDest, target: rgTarget });
            return;
        }
    }
    if (rustTarget) {
        const bunTarget = bunTargetFor(rustTarget);
        if (!bunTarget) {
            throw new Error(`unsupported rust target "${rustTarget}"`);
        }
        buildHostWithAssets(
            `bun build --compile --target=${bunTarget} apps/server/src/main.ts --outfile build/harnesys-host`,
        );
    } else {
        buildHostWithAssets(
            'bun build --compile apps/server/src/main.ts --outfile build/harnesys-host',
        );
    }
    stageSidecar(resolveBuiltBinary(join(root, 'build', 'harnesys-host')), dest);
    await stageRipgrepBinary({ outFile: rgDest, target: rgTarget });
}
