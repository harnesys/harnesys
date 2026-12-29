import type {
  ContentReplaceSourceResult,
  ContentSearchSourceResult,
  ContentStat,
  ContentTreeResult,
} from '@harnesys/contracts';
import type { ContentFs } from '../../domain/content/content-fs.ts';
import type {
  ContentDownload,
  ContentReadResult,
  ContentReplaceOptions,
  ContentSearchOptions,
  ContentWriteResult,
} from '../../domain/content/org-content.port.ts';
import { copyAt, duplicateAt, moveAt } from './content-copy.ts';
import { downloadAt, type ZipDirectory } from './content-download.ts';
import { mkdirAt, readAt, removeAt, statAt, writeAt } from './content-files.ts';
import { replaceSourceAt } from './content-replace.ts';
import { searchSourceAt } from './content-search.ts';
import { listTreeAt } from './content-tree.ts';

export interface ContentEngine {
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

export interface ContentEngineOptions {
  zipDirectory?: ZipDirectory;
}

export function createContentEngine(fs: ContentFs, options?: ContentEngineOptions): ContentEngine {
  return {
    tree: (root, relPath, treeOptions) => listTreeAt(fs, root, relPath, treeOptions),
    read: (root, relPath) => readAt(fs, root, relPath),
    write: (root, relPath, bytes, ifMatch, createOnly) =>
      writeAt({ fs, root, relPath, bytes, ifMatch, createOnly }),
    mkdir: (root, relPath) => mkdirAt(fs, root, relPath),
    remove: (root, relPath) => removeAt(fs, root, relPath),
    move: (root, fromRel, toRel) => moveAt(fs, root, fromRel, toRel),
    copy: (root, fromRel, toRel) => copyAt(fs, root, fromRel, toRel),
    stat: (root, relPath) => statAt(fs, root, relPath),
    duplicate: (root, relPath) => duplicateAt(fs, root, relPath),
    download: (root, relPath) => downloadAt(fs, root, relPath, options?.zipDirectory),
    search: (sourceId, root, relPath, query, searchOptions) =>
      searchSourceAt(fs, { sourceId, root, relPath, query, options: searchOptions }),
    replace: (root, relPath, query, replacement, replaceOptions) =>
      replaceSourceAt(fs, { root, relPath, query, replacement, options: replaceOptions }),
  };
}
