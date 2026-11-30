import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import type { ContentDownload } from '../../domain/content/org-content.port.ts';

export const SNAPSHOT_DATE = new Date('2024-01-02T03:04:05.000Z');

export interface GoldenFixture {
  base: string;
  root: string;
}

export function buildGoldenFixture(): GoldenFixture {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-content-golden-')));
  const root = join(base, 'root');
  const outside = join(base, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
  mkdirSync(join(root, 'nested', 'deep'), { recursive: true });
  mkdirSync(join(root, 'ignored-dir'));
  mkdirSync(join(root, '.git'));
  mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
  mkdirSync(join(root, 'юникод'));
  writeFileSync(join(outside, 'secret.txt'), 'outside secret\n');
  writeFileSync(join(root, '.gitignore'), 'ignored.txt\nignored-dir/\n*.log\n');
  writeFileSync(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(join(root, 'README.md'), '# Golden\nTODO first\nsecond TODO line\nПривет мир\n');
  writeFileSync(join(root, 'ignored.txt'), 'secret\n');
  writeFileSync(join(root, 'ignored-dir', 'inside.txt'), 'ignored dir\n');
  writeFileSync(join(root, 'nested', '.gitignore'), '*.tmp\n');
  writeFileSync(
    join(root, 'nested', 'keep.ts'),
    "const value = 'Done';\n// TODO: keep this line\n",
  );
  writeFileSync(join(root, 'nested', 'skip.tmp'), 'temporary TODO\n');
  writeFileSync(
    join(root, 'nested', 'deep', 'notes.md'),
    'alpha TODO beta\ngamma\ndelta TODO\nTODO at start\n',
  );
  writeFileSync(join(root, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;\n');
  writeFileSync(
    join(root, 'binary.bin'),
    Buffer.from([0x00, 0x01, 0x02, 0x03, 0xff, 0xfe, 0x54, 0x4f, 0x44, 0x4f]),
  );
  writeFileSync(join(root, 'big.txt'), 'x'.repeat(2_100_000));
  writeFileSync(join(root, 'long-line.txt'), `${'A'.repeat(300)}TODO${'B'.repeat(300)}\n`);
  writeFileSync(join(root, 'юникод', 'файл.md'), 'привет TODO\n');
  writeFileSync(join(root, 'tags.log'), 'log TODO\n');
  chmodSync(join(root, 'README.md'), 0o640);
  chmodSync(join(root, 'nested', 'keep.ts'), 0o600);
  symlinkSync(outside, join(root, 'escape'));
  symlinkSync(join(root, 'README.md'), join(root, 'inside-link.md'));
  pinTimes(root);
  pinTimes(outside);
  return { base, root };
}

export function removeGoldenFixture(fixture: GoldenFixture): void {
  rmSync(fixture.base, { recursive: true, force: true });
}

export function describeDownload(result: ContentDownload): unknown {
  if (!result.name.endsWith('.zip')) {
    return {
      name: result.name,
      bytesBase64: Buffer.from(result.bytes).toString('base64'),
    };
  }
  return { name: result.name, zip: describeZip(result.bytes) };
}

function pinTimes(dir: string): void {
  for (const entry of readdirSync(dir)) {
    const abs = join(dir, entry);
    if (!lstatSync(abs).isDirectory()) {
      utimesSync(abs, SNAPSHOT_DATE, SNAPSHOT_DATE);
    }
  }
  utimesSync(dir, SNAPSHOT_DATE, SNAPSHOT_DATE);
}

function describeZip(bytes: Uint8Array): unknown {
  const base = mkdtempSync(join(tmpdir(), 'harnesys-golden-zip-'));
  const archive = join(base, 'archive.zip');
  const extracted = join(base, 'out');
  try {
    writeFileSync(archive, bytes);
    mkdirSync(extracted);
    execFileSync('unzip', ['-oq', archive, '-d', extracted]);
    return { entries: readTree(extracted, extracted) };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

function readTree(dir: string, base: string): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    if (lstatSync(abs).isDirectory()) {
      Object.assign(entries, readTree(abs, base));
      continue;
    }
    entries[relative(base, abs).split(sep).join('/')] = readFileSync(abs).toString('base64');
  }
  return entries;
}
