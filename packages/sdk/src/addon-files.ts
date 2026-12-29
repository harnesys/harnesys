export type AddonFileEncoding = 'utf8' | 'base64';
export type AddonFileScope = 'thread' | 'workspace';

export interface AddonFileStat {
  path: string;
  name: string;
  size: number;
  mediaType: string;
  modifiedAt: string;
}

export interface AddonFileChunk {
  data: string;
  eof: boolean;
  size: number;
  mediaType: string;
  encoding?: AddonFileEncoding;
}

export interface AddonFileWriteResult {
  path: string;
  size: number;
}

export type AddonFileChatLink =
  | { source: 'thread'; threadId: string; path: string }
  | { source: 'project'; projectId: string; path: string; worktreeId?: string };

export interface AddonFileAttachment {
  path: string;
  name: string;
  mediaType: string;
  kind: 'image' | 'audio' | 'video' | 'file';
  sizeBytes: number;
  link: AddonFileChatLink;
}

export interface AddonFiles {
  stat(path: string): Promise<AddonFileStat>;
  read(params: {
    path: string;
    offset?: number;
    length?: number;
    encoding?: AddonFileEncoding;
  }): Promise<AddonFileChunk>;
  write(params: {
    path: string;
    data: string;
    append?: boolean;
    encoding?: AddonFileEncoding;
  }): Promise<AddonFileWriteResult>;
  locate(params: { scope: AddonFileScope }): Promise<{ path: string }>;
  /** Link an absolute file into the current thread. The bytes stay where they were written. */
  attach(params: { path: string; name?: string; mediaType?: string }): Promise<AddonFileAttachment>;
}
