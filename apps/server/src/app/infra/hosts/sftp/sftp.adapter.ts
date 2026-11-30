import { Injectable } from '@harnesys/brix';
import { HostConnectionException as HostConnectionError } from '../../../domain/host/host.error.ts';
import {
  type SftpEntry,
  SftpPort,
  type SftpSession,
  type SftpWriteOptions,
} from '../../../domain/host/sftp.port.ts';
import type { SshMasterInfo } from '../../../domain/host/ssh-master.port.ts';
import { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import { SftpUnavailableError } from './sftp.error.ts';
import { SftpClientSession } from './sftp-session.ts';

const IDLE_CLOSE_MS = 5 * 60 * 1000;

interface ManagedHooks {
  onUse: () => void;
  onClose: () => void;
  onBroken: () => void;
}

interface CachedSession {
  client: SftpClientSession;
  session: SftpSession;
  timer: ReturnType<typeof setTimeout> | null;
}

function sessionKey(orgId: string, connectionId: string): string {
  return `${orgId}:${connectionId}`;
}

class ManagedSftpSession implements SftpSession {
  constructor(
    private readonly inner: SftpClientSession,
    private readonly hooks: ManagedHooks,
  ) {}

  async stat(remotePath: string): Promise<SftpEntry> {
    return await this.run(() => this.inner.stat(remotePath));
  }

  async lstat(remotePath: string): Promise<SftpEntry> {
    return await this.run(() => this.inner.lstat(remotePath));
  }

  async readdir(remotePath: string): Promise<SftpEntry[]> {
    return await this.run(() => this.inner.readdir(remotePath));
  }

  async readFile(remotePath: string): Promise<Uint8Array> {
    return await this.run(() => this.inner.readFile(remotePath));
  }

  async writeFile(remotePath: string, data: Uint8Array, options?: SftpWriteOptions): Promise<void> {
    await this.run(() => this.inner.writeFile(remotePath, data, options));
  }

  async mkdir(remotePath: string, recursive?: boolean): Promise<void> {
    await this.run(() => this.inner.mkdir(remotePath, recursive));
  }

  async rmdir(remotePath: string): Promise<void> {
    await this.run(() => this.inner.rmdir(remotePath));
  }

  async remove(remotePath: string): Promise<void> {
    await this.run(() => this.inner.remove(remotePath));
  }

  async rename(fromPath: string, toPath: string): Promise<void> {
    await this.run(() => this.inner.rename(fromPath, toPath));
  }

  async symlink(targetPath: string, linkPath: string): Promise<void> {
    await this.run(() => this.inner.symlink(targetPath, linkPath));
  }

  async readlink(remotePath: string): Promise<string> {
    return await this.run(() => this.inner.readlink(remotePath));
  }

  async realpath(remotePath: string): Promise<string> {
    return await this.run(() => this.inner.realpath(remotePath));
  }

  async close(): Promise<void> {
    this.hooks.onClose();
    await this.inner.close();
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    this.hooks.onUse();
    try {
      return await operation();
    } catch (error) {
      if (error instanceof SftpUnavailableError) {
        this.hooks.onBroken();
        throw new HostConnectionError('SFTP_UNAVAILABLE', error.message);
      }
      throw error;
    }
  }
}

@Injectable()
export class SftpAdapter extends SftpPort {
  private readonly sessions = new Map<string, CachedSession>();
  private readonly openings = new Map<string, Promise<SftpSession>>();

  constructor(private readonly masters: SshMasterPort) {
    super();
  }

  async open(orgId: string, connectionId: string): Promise<SftpSession> {
    const key = sessionKey(orgId, connectionId);
    const pending = this.openings.get(key);
    if (pending !== undefined) {
      return await pending;
    }
    const opening = this.acquire(orgId, connectionId, key).finally(() => {
      this.openings.delete(key);
    });
    this.openings.set(key, opening);
    return await opening;
  }

  async onModuleDestroy(): Promise<void> {
    const entries = [...this.sessions.values()];
    this.sessions.clear();
    for (const entry of entries) {
      if (entry.timer !== null) {
        clearTimeout(entry.timer);
      }
      try {
        await entry.client.close();
      } catch {}
    }
  }

  private async acquire(orgId: string, connectionId: string, key: string): Promise<SftpSession> {
    let info: SshMasterInfo;
    try {
      info = await this.masters.ensure(orgId, connectionId);
    } catch (error) {
      this.forget(key);
      throw error;
    }
    const cached = this.sessions.get(key);
    if (cached?.client.isOpen) {
      this.touch(key);
      return cached.session;
    }
    this.forget(key);
    const client = new SftpClientSession({
      controlPath: info.controlPath,
      destination: info.destination,
    });
    try {
      await client.start();
    } catch (error) {
      if (error instanceof SftpUnavailableError) {
        throw new HostConnectionError('SFTP_UNAVAILABLE', error.message);
      }
      throw error;
    }
    const session = new ManagedSftpSession(client, {
      onUse: () => this.touch(key),
      onClose: () => this.dropIfCurrent(key, client),
      onBroken: () => this.dropIfCurrent(key, client),
    });
    this.sessions.set(key, { client, session, timer: null });
    this.touch(key);
    return session;
  }

  private touch(key: string): void {
    const entry = this.sessions.get(key);
    if (entry === undefined) {
      return;
    }
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
    }
    const timer = setTimeout(() => {
      const current = this.sessions.get(key);
      if (current === undefined || current.client !== entry.client) {
        return;
      }
      this.forget(key);
    }, IDLE_CLOSE_MS);
    timer.unref?.();
    entry.timer = timer;
  }

  private dropIfCurrent(key: string, client: SftpClientSession): void {
    const entry = this.sessions.get(key);
    if (entry === undefined || entry.client !== client) {
      return;
    }
    this.forget(key);
  }

  private forget(key: string): void {
    const entry = this.sessions.get(key);
    if (entry === undefined) {
      return;
    }
    this.sessions.delete(key);
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
    }
    void entry.client.close().catch(() => undefined);
  }
}
