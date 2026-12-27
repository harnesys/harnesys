import { afterAll, describe, expect, test } from 'bun:test';
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { ContentDownloadUnsupportedException } from '../../domain/content/content.error.ts';
import goldenFixture from './__fixtures__/content-engine.golden.json';
import {
  buildGoldenFixture,
  removeGoldenFixture,
  SNAPSHOT_DATE,
} from './content-engine.golden.fixture.ts';
import { runGoldenScenario } from './content-engine.golden.scenario.ts';
import { createContentEngine } from './content-engine.ts';
import { LocalContentFs } from './local-content-fs.ts';
import { downloadLocalDirectory } from './local-content-ops.ts';

const fixture = buildGoldenFixture();
const modesFixture = buildGoldenFixture();
const linksFixture = buildGoldenFixture();
const localFs = new LocalContentFs();
const engine = createContentEngine(localFs, {
  zipDirectory: (root, relPath) => downloadLocalDirectory(localFs, root, relPath),
});
const plainEngine = createContentEngine(new LocalContentFs());

afterAll(() => {
  removeGoldenFixture(fixture);
  removeGoldenFixture(modesFixture);
  removeGoldenFixture(linksFixture);
});

describe('content engine golden', () => {
  test('matches outputs captured from the previous sync implementation', async () => {
    expect(await runGoldenScenario(engine, fixture)).toEqual(goldenFixture);
  });

  test('keeps the etag contract and preserves file mode on atomic writes', async () => {
    const read = await engine.read(modesFixture.root, 'README.md');
    const before = statSync(join(modesFixture.root, 'README.md'));
    expect(read.etag).toBe(`"${before.mtimeMs.toString(16)}-${before.size.toString(16)}"`);
    expect(read.mtime).toBe(SNAPSHOT_DATE.toISOString());

    await engine.write(modesFixture.root, 'README.md', new TextEncoder().encode('# mode\n'));
    const after = statSync(join(modesFixture.root, 'README.md'));
    expect(after.mode & 0o777).toBe(0o640);
    expect(readdirSync(join(modesFixture.root)).filter((name) => name.endsWith('.tmp'))).toEqual(
      [],
    );

    const newFile = join(modesFixture.root, 'created.txt');
    await engine.write(modesFixture.root, 'created.txt', new TextEncoder().encode('created\n'));
    utimesSync(newFile, SNAPSHOT_DATE, SNAPSHOT_DATE);
    const created = await engine.read(modesFixture.root, 'created.txt');
    expect(created.etag).toBe(
      `"${statSync(newFile).mtimeMs.toString(16)}-${statSync(newFile).size.toString(16)}"`,
    );
  });

  test('recreates symlinks instead of materializing their targets on copy and duplicate', async () => {
    const root = linksFixture.root;
    const source = join(root, 'links-src');
    const outsideTarget = join(linksFixture.base, 'outside');
    mkdirSync(source);
    writeFileSync(join(source, 'file.txt'), 'file\n');
    symlinkSync('../README.md', join(source, 'relative-link'));
    symlinkSync(outsideTarget, join(source, 'outside-link'));

    await engine.copy(root, 'links-src', 'links-copy');
    const copied = join(root, 'links-copy');
    expectSymlink(join(root, 'links-copy', 'relative-link'), '../README.md');
    expectSymlink(join(root, 'links-copy', 'outside-link'), outsideTarget);
    expect(readFileSync(join(copied, 'file.txt'), 'utf8')).toBe('file\n');

    await engine.copy(root, 'inside-link.md', 'copied-link.md');
    expectSymlink(join(root, 'copied-link.md'), join(root, 'README.md'));

    await engine.duplicate(root, 'links-copy');
    const duplicated = join(root, 'links-copy copy');
    expectSymlink(join(duplicated, 'relative-link'), '../README.md');
    expectSymlink(join(duplicated, 'outside-link'), outsideTarget);
    expect(readFileSync(join(duplicated, 'file.txt'), 'utf8')).toBe('file\n');

    await engine.move(root, 'links-copy', 'links-moved');
    const moved = join(root, 'links-moved');
    expectSymlink(join(moved, 'relative-link'), '../README.md');
    expectSymlink(join(moved, 'outside-link'), outsideTarget);
    expect(readFileSync(join(moved, 'file.txt'), 'utf8')).toBe('file\n');
  });

  test('createOnly rejects existing paths without overwriting them', async () => {
    await expect(
      engine.write(modesFixture.root, 'README.md', new TextEncoder().encode('nope\n'), null, true),
    ).rejects.toThrow('Destination already exists: README.md');
    expect(readFileSync(join(modesFixture.root, 'README.md'), 'utf8')).toBe('# mode\n');
    await engine.write(
      modesFixture.root,
      'created-only.txt',
      new TextEncoder().encode('created\n'),
      null,
      true,
    );
    expect(readFileSync(join(modesFixture.root, 'created-only.txt'), 'utf8')).toBe('created\n');
  });

  test('rejects directory download without a zip provider', async () => {
    await expect(plainEngine.download(modesFixture.root, 'nested')).rejects.toBeInstanceOf(
      ContentDownloadUnsupportedException,
    );
    await expect(plainEngine.download(modesFixture.root, 'nested')).rejects.toThrow(
      'Directory download is not supported by this content backend: nested',
    );
  });
});

function expectSymlink(path: string, target: string): void {
  expect(lstatSync(path).isSymbolicLink()).toBe(true);
  expect(readlinkSync(path)).toBe(target);
}
