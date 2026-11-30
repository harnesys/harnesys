import type {
  ContentFs,
  ContentFsEntry,
  ContentFsMkdirOptions,
  ContentFsNodeType,
  ContentFsRemoveOptions,
  ContentFsStat,
} from '../../../domain/content/content-fs.ts';
import type { SftpEntry, SftpEntryKind, SftpSession } from '../../../domain/host/sftp.port.ts';
import { isMissingSftpEntry, mapSftpContentError } from './sftp-content-errors.ts';

export class SftpContentFs implements ContentFs {
  constructor(private readonly session: SftpSession) {}

  async lstat(path: string): Promise<ContentFsStat | null> {
    return await this.readStat(path, false);
  }

  async stat(path: string): Promise<ContentFsStat | null> {
    return await this.readStat(path, true);
  }

  async readdir(path: string): Promise<ContentFsEntry[]> {
    try {
      const entries = await this.session.readdir(path);
      return entries.map((entry) => ({ name: entry.name, type: nodeType(entry.kind) }));
    } catch (error) {
      throw mapSftpContentError(error, path);
    }
  }

  async readFile(path: string): Promise<Uint8Array> {
    try {
      return await this.session.readFile(path);
    } catch (error) {
      throw mapSftpContentError(error, path);
    }
  }

  async writeFile(path: string, bytes: Uint8Array): Promise<void> {
    try {
      await this.session.writeFile(path, bytes);
    } catch (error) {
      throw mapSftpContentError(error, path);
    }
  }

  async mkdir(path: string, options?: ContentFsMkdirOptions): Promise<void> {
    try {
      await this.session.mkdir(path, options?.recursive === true);
    } catch (error) {
      throw mapSftpContentError(error, path);
    }
  }

  async remove(path: string, options?: ContentFsRemoveOptions): Promise<void> {
    try {
      if (options?.recursive === true) {
        await this.session.remove(path);
        return;
      }
      const entry = await this.session.lstat(path);
      if (entry.kind === 'directory') {
        await this.session.rmdir(path);
        return;
      }
      await this.session.remove(path);
    } catch (error) {
      if (isMissingSftpEntry(error)) {
        return;
      }
      throw mapSftpContentError(error, path);
    }
  }

  async rename(from: string, to: string): Promise<void> {
    try {
      await this.session.rename(from, to);
    } catch (error) {
      throw mapSftpContentError(error, from);
    }
  }

  async symlink(target: string, path: string): Promise<void> {
    try {
      await this.session.symlink(target, path);
    } catch (error) {
      throw mapSftpContentError(error, path);
    }
  }

  async realpath(path: string): Promise<string> {
    try {
      return await this.session.realpath(path);
    } catch (error) {
      throw mapSftpContentError(error, path);
    }
  }

  async readlink(path: string): Promise<string> {
    try {
      return await this.session.readlink(path);
    } catch (error) {
      throw mapSftpContentError(error, path);
    }
  }

  private async readStat(path: string, follow: boolean): Promise<ContentFsStat | null> {
    try {
      const entry = follow ? await this.session.stat(path) : await this.session.lstat(path);
      return statOf(entry);
    } catch (error) {
      if (isMissingSftpEntry(error)) {
        return null;
      }
      throw mapSftpContentError(error, path);
    }
  }
}

function statOf(entry: SftpEntry): ContentFsStat {
  return {
    type: nodeType(entry.kind),
    size: entry.size,
    mtimeMs: entry.mtimeMs,
    mode: entry.mode,
  };
}

function nodeType(kind: SftpEntryKind): ContentFsNodeType {
  switch (kind) {
    case 'directory':
      return 'dir';
    case 'file':
      return 'file';
    case 'symlink':
      return 'symlink';
    default:
      return 'other';
  }
}
