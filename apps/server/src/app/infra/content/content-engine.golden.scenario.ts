import type {
  ContentReplaceSourceResult,
  ContentSearchSourceResult,
  ContentStat,
  ContentTreeResult,
} from '@harnesys/contracts';
import type {
  ContentDownload,
  ContentReadResult,
  ContentReplaceOptions,
  ContentSearchOptions,
  ContentWriteResult,
} from '../../domain/content/org-content.port.ts';
import { encodeError, encodeValue } from './content-engine.golden.encode.ts';
import { describeDownload, type GoldenFixture } from './content-engine.golden.fixture.ts';

export interface GoldenScenarioImpl {
  tree(
    root: string,
    relPath: string,
    options?: { includeIgnored?: boolean; depth?: number },
  ): Promise<ContentTreeResult>;
  read(root: string, relPath: string): Promise<ContentReadResult>;
  write(
    root: string,
    relPath: string,
    bytes: Uint8Array,
    ifMatch?: string | null,
    createOnly?: boolean,
  ): Promise<ContentWriteResult>;
  mkdir(root: string, relPath: string): Promise<void>;
  remove(root: string, relPath: string): Promise<void>;
  move(root: string, fromRel: string, toRel: string): Promise<void>;
  copy(root: string, fromRel: string, toRel: string): Promise<void>;
  stat(root: string, relPath: string): Promise<ContentStat>;
  duplicate(root: string, relPath: string): Promise<ContentStat>;
  download(root: string, relPath: string): Promise<ContentDownload>;
  search(
    sourceId: string,
    root: string,
    relPath: string,
    query: string,
    options: ContentSearchOptions,
  ): Promise<ContentSearchSourceResult>;
  replace(
    root: string,
    relPath: string,
    query: string,
    replacement: string,
    options: ContentReplaceOptions,
  ): Promise<ContentReplaceSourceResult>;
}

export async function runGoldenScenario(
  impl: GoldenScenarioImpl,
  fixture: GoldenFixture,
): Promise<Record<string, unknown>> {
  const root = fixture.root;
  const out: Record<string, unknown> = {};
  const step = async (name: string, run: () => Promise<unknown>): Promise<void> => {
    try {
      out[name] = encodeValue(await run(), name);
    } catch (err) {
      out[name] = encodeError(err);
    }
  };
  const stepDownload = async (name: string, run: () => Promise<ContentDownload>): Promise<void> => {
    try {
      out[name] = describeDownload(await run());
    } catch (err) {
      out[name] = encodeError(err);
    }
  };
  const sourceId = 'src-golden';

  await step('tree.root', () => impl.tree(root, ''));
  await step('tree.includeIgnored', () => impl.tree(root, '', { includeIgnored: true }));
  await step('tree.depth1', () => impl.tree(root, '', { depth: 1 }));
  await step('tree.nested', () => impl.tree(root, 'nested'));
  await step('tree.missing', () => impl.tree(root, 'missing'));
  await step('tree.file', () => impl.tree(root, 'README.md'));
  await step('tree.escape', () => impl.tree(root, 'escape'));
  await step('tree.parentEscape', () => impl.tree(root, '..'));

  await step('read.readme', () => impl.read(root, 'README.md'));
  await step('read.binary', () => impl.read(root, 'binary.bin'));
  await step('read.big', () => impl.read(root, 'big.txt'));
  await step('read.missing', () => impl.read(root, 'missing.txt'));
  await step('read.dir', () => impl.read(root, 'nested'));
  await step('read.escape', () => impl.read(root, 'escape/secret.txt'));
  await step('read.absolute', () => impl.read(root, '/etc/passwd'));

  await step('stat.file', () => impl.stat(root, 'README.md'));
  await step('stat.dir', () => impl.stat(root, 'nested'));
  await step('stat.missing', () => impl.stat(root, 'missing.txt'));
  await step('stat.escape', () => impl.stat(root, 'escape/secret.txt'));

  await step('search.default', () =>
    impl.search(sourceId, root, '', 'TODO', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: [],
      limit: 100,
    }),
  );
  await step('search.regex', () =>
    impl.search(sourceId, root, '', 'TODO\\s+beta', {
      caseSensitive: true,
      wholeWord: false,
      regex: true,
      mask: [],
      limit: 100,
    }),
  );
  await step('search.wholeWord', () =>
    impl.search(sourceId, root, '', 'todo', {
      caseSensitive: false,
      wholeWord: true,
      regex: false,
      mask: [],
      limit: 100,
    }),
  );
  await step('search.mask', () =>
    impl.search(sourceId, root, '', 'TODO', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: ['*.md'],
      limit: 100,
    }),
  );
  await step('search.truncated', () =>
    impl.search(sourceId, root, '', 'TODO', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: ['юникод/файл.md'],
      limit: 1,
    }),
  );
  await step('search.dir', () =>
    impl.search(sourceId, root, 'nested', 'todo', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: [],
      limit: 100,
    }),
  );
  await step('search.invalidRegex', () =>
    impl.search(sourceId, root, '', '[', {
      caseSensitive: false,
      wholeWord: false,
      regex: true,
      mask: [],
      limit: 100,
    }),
  );
  await step('search.longLine', () =>
    impl.search(sourceId, root, '', 'TODO', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: ['long-line.txt'],
      limit: 100,
    }),
  );

  await step('replace.dryRun', () =>
    impl.replace(root, '', 'TODO', 'DONE', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: [],
      dryRun: true,
    }),
  );
  await step('replace.apply', () =>
    impl.replace(root, '', 'TODO', 'DONE', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: [],
      dryRun: false,
    }),
  );
  await step('replace.apply.readme', () => impl.read(root, 'README.md'));
  await step('replace.apply.notes', () => impl.read(root, 'nested/deep/notes.md'));
  await step('replace.apply.keep', () => impl.read(root, 'nested/keep.ts'));
  await step('replace.targeted', () =>
    impl.replace(root, '', 'DONE', 'DONE!', {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      mask: [],
      dryRun: false,
      targets: [{ path: 'nested/deep/notes.md', line: 3, column: 7, matchText: 'DONE' }],
    }),
  );
  await step('replace.targeted.notes', () => impl.read(root, 'nested/deep/notes.md'));
  await step('replace.regex', () =>
    impl.replace(root, '', 'DONE', '[$&]', {
      caseSensitive: false,
      wholeWord: false,
      regex: true,
      mask: ['README.md'],
      dryRun: false,
    }),
  );
  await step('replace.regex.readme', () => impl.read(root, 'README.md'));

  await step('write.create', () =>
    impl.write(root, 'new/created.txt', new TextEncoder().encode('hello\n')),
  );
  await step('write.create.read', () => impl.read(root, 'new/created.txt'));
  await step('write.create.stat', () => impl.stat(root, 'new/created.txt'));

  const current = await impl.read(root, 'README.md');
  await step('write.overwrite', () =>
    impl.write(root, 'README.md', new TextEncoder().encode('# Golden replaced\n'), current.etag),
  );
  await step('write.overwrite.read', () => impl.read(root, 'README.md'));
  await step('write.stale', () =>
    impl.write(root, 'README.md', new TextEncoder().encode('stale\n'), '"deadbeef-1"'),
  );
  await step('write.missingIfMatch', () =>
    impl.write(root, 'new/missing.txt', new TextEncoder().encode('missing\n'), '"deadbeef-1"'),
  );
  await step('write.directory', () =>
    impl.write(root, 'nested', new TextEncoder().encode('directory\n')),
  );

  await step('mkdir.new', () => impl.mkdir(root, 'new-dir'));
  await step('mkdir.existing', () => impl.mkdir(root, 'new-dir'));
  await step('mkdir.root', () => impl.mkdir(root, ''));
  await step('remove.dir', () => impl.remove(root, 'new-dir'));
  await step('remove.dir.stat', () => impl.stat(root, 'new-dir'));
  await step('remove.root', () => impl.remove(root, ''));
  await step('remove.missing', () => impl.remove(root, 'missing'));

  await step('copy.file', () => impl.copy(root, 'README.md', 'copied/README.md'));
  await step('copy.file.read', () => impl.read(root, 'copied/README.md'));
  await step('copy.dir', () => impl.copy(root, 'nested', 'nested-copy'));
  await step('copy.dir.tree', () => impl.tree(root, 'nested-copy'));
  await step('copy.root', () => impl.copy(root, '', 'root-copy'));
  await step('copy.exists', () => impl.copy(root, 'README.md', 'nested'));

  await step('move.file', () => impl.move(root, 'copied/README.md', 'moved/README.md'));
  await step('move.file.stat', () => impl.stat(root, 'moved/README.md'));
  await step('move.missing', () => impl.move(root, 'missing.txt', 'moved/missing.txt'));
  await step('move.exists', () => impl.move(root, 'moved/README.md', 'README.md'));
  await step('move.dir', () => impl.move(root, 'nested-copy', 'nested-moved'));
  await step('move.dir.tree', () => impl.tree(root, 'nested-moved'));

  await step('duplicate.file', () => impl.duplicate(root, 'README.md'));
  await step('duplicate.file.again', () => impl.duplicate(root, 'README.md'));
  await step('duplicate.dir', () => impl.duplicate(root, 'nested-moved'));
  await step('duplicate.root', () => impl.duplicate(root, ''));

  await stepDownload('download.file', () => impl.download(root, 'README.md'));
  await stepDownload('download.dir', () => impl.download(root, 'nested-moved'));
  await step('download.missing', () => impl.download(root, 'missing'));

  return out;
}
