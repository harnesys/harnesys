import { execSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = join(import.meta.dir, '..');

const VERSION_FILES = [
    'apps/desktop/package.json',
    'apps/desktop/src-tauri/tauri.conf.json',
    'apps/server/package.json',
    'apps/webui/package.json',
    'apps/cli/package.json',
] as const;

const CARGO_TOML = 'apps/desktop/src-tauri/Cargo.toml';
const CARGO_LOCK = 'apps/desktop/src-tauri/Cargo.lock';

function fail(message: string): never {
    console.error(`release: ${message}`);
    process.exit(1);
}

function git(command: string, env: NodeJS.ProcessEnv = process.env): string {
    return execSync(`git ${command}`, { cwd: root, encoding: 'utf8', env }).trim();
}

function restore(originals: Map<string, string>): void {
    for (const [file, text] of originals) {
        writeFileSync(join(root, file), text);
    }
}

function changelog(): string {
    const prev = git('tag --sort=-v:refname').split('\n').filter(Boolean)[0];
    let body = "## What's Changed\n";
    if (prev) {
        const commits = git(`log --no-merges --format='- %s' ${prev}..HEAD`)
            .split('\n')
            .filter((line) => line !== '' && !line.startsWith('- release v'));
        body += `${commits.join('\n')}\n`;
    }
    body += '\nOther improvements to the stability and security of the app.\n';
    return body;
}

function bumpJson(text: string, version: string): string {
    const json = JSON.parse(text) as { version: string };
    json.version = version;
    return `${JSON.stringify(json, null, 2)}\n`;
}

function bumpCargo(text: string, version: string): string {
    let inPackage = false;
    let done = false;
    const lines = text.split('\n').map((line) => {
        if (line === '[package]') {
            inPackage = true;
            return line;
        }
        if (inPackage && line.startsWith('[')) {
            inPackage = false;
            return line;
        }
        if (inPackage && !done && line.startsWith('version = ')) {
            done = true;
            return `version = "${version}"`;
        }
        return line;
    });
    if (!done) fail(`no version key in [package] of ${CARGO_TOML}`);
    return lines.join('\n');
}

function main(): void {
    const args = process.argv.slice(2);
    const dryRun = args.includes('--dry-run');
    const version = args.find((a) => a !== '--dry-run');
    if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
        fail('usage: bun run release <semver> [--dry-run]');
    }
    if (git('status --porcelain') !== '') {
        fail('working tree is not clean — commit or stash first');
    }
    if (git(`tag --list v${version}`) !== '') {
        fail(`tag v${version} already exists — choose a new version`);
    }

    try {
        execSync('bun run docs:site', { cwd: root, stdio: 'inherit' });
    } catch {
        fail(
            'user docs check failed — update the affected pages or stamp the reviewed groups, ' +
                'commit the result, then retry the release',
        );
    }
    try {
        execSync('bun run gates --plain', { cwd: root, stdio: 'inherit' });
    } catch {
        fail('pre-release gates failed — fix them and rerun; no version files or tags were changed');
    }

    const oldVersion = (
        JSON.parse(readFileSync(join(root, 'apps/cli/package.json'), 'utf8')) as {
            version: string;
        }
    ).version;
    const bodyPath = resolve(root, git('rev-parse --git-path HARNESYS_TAG_EDITMSG'));
    const originals = new Map<string, string>();
    for (const file of VERSION_FILES) {
        const path = join(root, file);
        const text = readFileSync(path, 'utf8');
        originals.set(file, text);
        writeFileSync(path, bumpJson(text, version));
    }
    const cargoPath = join(root, CARGO_TOML);
    const cargoText = readFileSync(cargoPath, 'utf8');
    originals.set(CARGO_TOML, cargoText);
    writeFileSync(cargoPath, bumpCargo(cargoText, version));
    originals.set(CARGO_LOCK, readFileSync(join(root, CARGO_LOCK), 'utf8'));

    const docsChanged: string[] = [];
    if (oldVersion !== version) {
        for (const file of git('ls-files -- apps/docs/content').split('\n').filter(Boolean)) {
            const text = readFileSync(join(root, file), 'utf8');
            if (!text.includes(oldVersion)) {
                continue;
            }
            originals.set(file, text);
            writeFileSync(join(root, file), text.split(oldVersion).join(version));
            docsChanged.push(file);
        }
    }
    try {
        execSync('bun run scripts/check-doc-freshness.ts check --no-review', {
            cwd: root,
            stdio: 'inherit',
        });
    } catch {
        restore(originals);
        fail('version bump broke user docs — files restored, update the affected docs');
    }

    const files = [...VERSION_FILES, CARGO_TOML, CARGO_LOCK, ...docsChanged].join(' ');
    const plan = [
        `cargo update -p desktop  (in ${join(root, 'apps/desktop/src-tauri')})`,
        `git add ${files}`,
        `git commit -m "release v${version}"`,
        `git tag -a v${version} -F ${bodyPath}`,
        `git push origin HEAD && git push origin v${version}`,
    ];
    writeFileSync(bodyPath, changelog());
    if (dryRun) {
        console.log(`\n${readFileSync(bodyPath, 'utf8')}`);
        console.log(plan.join('\n'));
        unlinkSync(bodyPath);
        restore(originals);
        console.log('release: dry-run, files restored');
        return;
    }
    let committed = false;
    let failure: string | null = null;
    try {
        execSync(`${process.env.EDITOR ?? 'vi'} "${bodyPath}"`, {
            cwd: root,
            stdio: 'inherit',
        });
        const body = readFileSync(bodyPath, 'utf8').trim();
        if (body === '') {
            throw new Error('release notes are empty');
        }
        console.log(`\n${body}\n`);
        console.log(plan.join('\n'));
        execSync('cargo update -p desktop', {
            cwd: join(root, 'apps/desktop/src-tauri'),
            stdio: 'inherit',
        });
        git(`add ${files}`);
        git(`commit -m "release v${version}"`, {
            ...process.env,
            HARNESYS_RELEASE_COMMIT: '1',
        });
        committed = true;
        git(`tag -a v${version} -F "${bodyPath}"`);
        git('push origin HEAD');
        git(`push origin v${version}`);
    } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
    } finally {
        if (existsSync(bodyPath)) {
            unlinkSync(bodyPath);
        }
        if (!committed) {
            restore(originals);
            try {
                execSync(`git reset -q -- ${files}`, { cwd: root, stdio: 'ignore' });
            } catch {
                // Best effort: the files themselves are already restored.
            }
        }
    }
    if (failure !== null) {
        if (!committed) {
            fail(`release failed before commit — version files restored: ${failure}`);
        }
        fail(`release failed after commit v${version}: ${failure}`);
    }
}

main();
