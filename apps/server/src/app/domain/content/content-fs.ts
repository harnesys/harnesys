export type ContentFsNodeType = 'file' | 'dir' | 'symlink' | 'other';

export interface ContentFsStat {
  type: ContentFsNodeType;
  size: number;
  mtimeMs: number;
  mode: number;
}

export interface ContentFsEntry {
  name: string;
  type: ContentFsNodeType;
}

export interface ContentFsMkdirOptions {
  recursive?: boolean;
  mode?: number;
}

export interface ContentFsRemoveOptions {
  recursive?: boolean;
}

export interface ContentFs {
  lstat(path: string): Promise<ContentFsStat | null>;
  stat(path: string): Promise<ContentFsStat | null>;
  readdir(path: string): Promise<ContentFsEntry[]>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  mkdir(path: string, options?: ContentFsMkdirOptions): Promise<void>;
  remove(path: string, options?: ContentFsRemoveOptions): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copyFile?(from: string, to: string): Promise<void>;
  symlink(target: string, path: string): Promise<void>;
  realpath(path: string): Promise<string>;
  readlink(path: string): Promise<string>;
}
