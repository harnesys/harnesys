import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');

interface PackageTarget {
  id: string;
  name: string;
  packageJson: string;
  tagPrefix: string;
  workflow: string;
  docsGroup: string;
}

const TARGETS: Record<string, PackageTarget> = {
  sdk: {
    id: 'sdk',
    name: '@harnesys/sdk',
    packageJson: 'packages/sdk/package.json',
    tagPrefix: 'sdk-v',
    workflow: 'sdk-publish.yml',
    docsGroup: 'integrations-addons',
  },
  'create-addon': {
    id: 'create-addon',
    name: '@harnesys/create-addon',
    packageJson: 'packages/create-addon/package.json',
    tagPrefix: 'create-addon-v',
    workflow: 'create-addon-publish.yml',
    docsGroup: 'integrations-addons',
  },
};

const VERSIONING_DOC = 'apps/docs/content/reference/versioning.md';

function fail(message: string): never {
  console.error(`release-package: ${message}`);
  process.exit(1);
}

function git(args: string[], env: NodeJS.ProcessEnv = process.env): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', env }).trim();
}

function usage(): never {
  fail(
    'usage: bun run release:sdk <semver> [--message <text>] [--dry-run] [--no-push]\n' +
      '       bun run release:create-addon <semver> [--message <text>] [--dry-run] [--no-push]',
  );
}

function updateJsonVersion(text: string, version: string): string {
  const json = JSON.parse(text) as { version: string };
  json.version = version;
  return `${JSON.stringify(json, null, 2)}\n`;
}

function updateVersioningDoc(
  text: string,
  target: PackageTarget,
  oldVersion: string,
  newVersion: string,
): string {
  let matched = false;
  const next = text.split('\n').map((line) => {
    if (!line.startsWith(`| \`${target.name}\` |`)) {
      return line;
    }
    const oldCell = `\`${oldVersion}\``;
    if (!line.includes(oldCell)) {
      return line;
    }
    matched = true;
    return line.replace(oldCell, `\`${newVersion}\``);
  });
  if (!matched) {
    fail(`${VERSIONING_DOC} has no ${target.name} row with version ${oldVersion}`);
  }
  return next.join('\n');
}

function main(): void {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const noPush = args.includes('--no-push');
  const messageFlagIndex = args.findIndex((arg) => arg === '--message' || arg === '-m');
  const description =
    messageFlagIndex >= 0 ? (args[messageFlagIndex + 1] ?? '').trim() : '';
  if (messageFlagIndex >= 0 && description === '') {
    fail('--message requires a value');
  }

  const positional = args.filter((arg, index) => {
    if (arg.startsWith('--')) {
      return false;
    }
    if (messageFlagIndex >= 0 && index === messageFlagIndex + 1) {
      return false;
    }
    if (arg === '-m') {
      return false;
    }
    return true;
  });
  if (positional.includes('--help') || positional.includes('-h') || positional.length !== 2) {
    usage();
  }
  const [targetId, version] = positional;
  if (targetId === undefined || version === undefined) {
    usage();
  }
  const target = TARGETS[targetId];
  if (target === undefined) {
    fail(`unknown package "${targetId}" (expected ${Object.keys(TARGETS).join(' or ')})`);
  }
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    fail(`invalid semver "${version}" (expected X.Y.Z or X.Y.Z-prerelease)`);
  }

  if (git(['status', '--porcelain']) !== '') {
    fail('working tree is not clean — commit or stash first');
  }
  const tag = `${target.tagPrefix}${version}`;
  if (git(['tag', '--list', tag]) !== '') {
    fail(`tag ${tag} already exists — choose a new version`);
  }

  const packagePath = join(root, target.packageJson);
  const packageText = readFileSync(packagePath, 'utf8');
  const oldVersion = (JSON.parse(packageText) as { version: string }).version;
  if (oldVersion === version) {
    fail(`${target.name} is already at ${version}`);
  }
  const docPath = join(root, VERSIONING_DOC);
  const docText = readFileSync(docPath, 'utf8');

  const nextPackageText = updateJsonVersion(packageText, version);
  const nextDocText = updateVersioningDoc(docText, target, oldVersion, version);
  const commitMessage = `release(${target.id}): ${version}${description ? ` — ${description}` : ''}`;
  const trailer = `Docs-Review: ${target.docsGroup} — package version bump only`;
  const plan = [
    `bump ${target.name} ${oldVersion} -> ${version} in ${target.packageJson}`,
    `update ${VERSIONING_DOC}`,
    `git commit -m "${commitMessage}" -m "${trailer}"`,
    `git tag -a ${tag} -m "${commitMessage}"`,
    ...(noPush ? [] : [`git push origin HEAD`, `git push origin ${tag}`]),
  ];

  try {
    writeFileSync(packagePath, nextPackageText);
    writeFileSync(docPath, nextDocText);
  } catch (error) {
    writeFileSync(packagePath, packageText);
    writeFileSync(docPath, docText);
    fail(error instanceof Error ? error.message : String(error));
  }

  if (dryRun) {
    console.log(plan.join('\n'));
    writeFileSync(packagePath, packageText);
    writeFileSync(docPath, docText);
    console.log('release-package: dry-run, files restored');
    return;
  }

  let committed = false;
  let failure: string | null = null;
  try {
    git(['add', target.packageJson, VERSIONING_DOC]);
    git(['commit', '-m', commitMessage, '-m', trailer, '--', target.packageJson, VERSIONING_DOC]);
    committed = true;
    git(['tag', '-a', tag, '-m', commitMessage]);
    if (!noPush) {
      git(['push', 'origin', 'HEAD']);
      git(['push', 'origin', tag]);
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }

  if (failure !== null) {
    if (!committed) {
      writeFileSync(packagePath, packageText);
      writeFileSync(docPath, docText);
      try {
        git(['reset', '-q', '--', target.packageJson, VERSIONING_DOC]);
      } catch {
        // Best effort: the files themselves are already restored.
      }
      fail(`release failed before commit — files restored: ${failure}`);
    }
    fail(`release failed after commit ${tag}: ${failure}`);
  }

  if (noPush) {
    console.log(`release-package: created ${tag} (not pushed; workflow ${target.workflow} needs the tag on origin)`);
  } else {
    console.log(`release-package: pushed ${tag}; ${target.workflow} will publish ${target.name}@${version}`);
  }
}

main();
