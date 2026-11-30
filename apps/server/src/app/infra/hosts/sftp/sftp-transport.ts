import type { Subprocess } from 'bun';
import { SftpError } from '../../../domain/host/sftp.port.ts';
import { SftpUnavailableError, sftpStatusError } from './sftp.error.ts';
import { SFTP_STATUS, SFTP_VERSION, type SftpAttrs } from './sftp-attrs.ts';
import {
  decodeSftpPacket,
  encodeClose,
  encodeInit,
  encodeOpen,
  expectHandle,
  expectOkStatus,
  type SftpResponse,
  type SftpVersionResponse,
} from './sftp-codec.ts';
import { type SftpFrame, SftpFramer } from './sftp-framer.ts';
import {
  type PendingRequest,
  type SftpFileChannel,
  type SftpTransportOptions,
  type VersionWaiter,
} from './sftp-transport.types.ts';

const MAX_IN_FLIGHT = 64;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const START_TIMEOUT_MS = 15_000;
const STDERR_LIMIT = 8 * 1024;
const SHUTDOWN_TIMEOUT_MS = 2_000;
const MAX_REQUEST_ID = 0xffffffff;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class SftpTransport implements SftpFileChannel {
  private proc: Subprocess<'pipe', 'pipe', 'pipe'> | null = null;
  private readonly framer = new SftpFramer();
  private readonly pending = new Map<number, PendingRequest>();
  private readonly waiters: Array<() => void> = [];
  private readonly timeoutMs: number;
  private stderrText = '';
  private stderrDone: Promise<void> = Promise.resolve();
  private versionWaiter: VersionWaiter | null = null;
  private nextId = 1;
  private closed = false;
  private started = false;

  constructor(private readonly options: SftpTransportOptions) {
    this.timeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  get isOpen(): boolean {
    return this.started && !this.closed;
  }

  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;
    try {
      this.proc = Bun.spawn(
        [
          'ssh',
          '-S',
          this.options.controlPath,
          '-o',
          'BatchMode=yes',
          this.options.destination,
          '-s',
          'sftp',
        ],
        { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
      );
    } catch (error) {
      this.started = false;
      throw new SftpUnavailableError(`Unable to start the SFTP subsystem: ${errorMessage(error)}`);
    }
    const proc = this.proc;
    const versionPromise = this.awaitVersion();
    void versionPromise.catch(() => undefined);
    this.stderrDone = this.readStderr(proc);
    void this.readStdout(proc);
    try {
      await this.send(encodeInit());
      const version = await versionPromise;
      if (version.version !== SFTP_VERSION) {
        throw new SftpUnavailableError(`Unsupported SFTP protocol version: ${version.version}`);
      }
    } catch (error) {
      await this.shutdown();
      if (error instanceof SftpUnavailableError) {
        throw error;
      }
      throw new SftpUnavailableError(errorMessage(error));
    }
  }

  async close(): Promise<void> {
    await this.shutdown();
  }

  async request(build: (id: number) => Uint8Array, context: string): Promise<SftpResponse> {
    await this.acquireSlot();
    if (this.closed) {
      throw new SftpUnavailableError('SFTP session is closed');
    }
    const id = this.allocateId();
    const responsePromise = new Promise<SftpResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.settle(id);
        reject(new SftpError('SFTP_FAILURE', `SFTP request timed out: ${context}`));
      }, this.timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer, context });
    });
    try {
      await this.send(build(id));
    } catch (error) {
      this.settle(id);
      throw error;
    }
    return responsePromise;
  }

  async openHandle(remotePath: string, pflags: number, attrs: SftpAttrs = {}): Promise<Uint8Array> {
    const response = await this.request(
      (id) => encodeOpen(id, remotePath, pflags, attrs),
      `open ${remotePath}`,
    );
    return expectHandle(response);
  }

  async closeHandle(handle: Uint8Array): Promise<void> {
    const response = await this.request((id) => encodeClose(id, handle), 'close handle');
    expectOkStatus(response);
  }

  protected async shutdown(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.teardown(new SftpUnavailableError('SFTP session closed'));
    const proc = this.proc;
    if (proc === null) {
      return;
    }
    try {
      await proc.stdin.end();
    } catch {}
    const timedOut = await Promise.race([
      proc.exited.then(() => false),
      Bun.sleep(SHUTDOWN_TIMEOUT_MS).then(() => true),
    ]);
    if (timedOut) {
      try {
        proc.kill();
      } catch {}
    }
  }

  private async awaitVersion(): Promise<SftpVersionResponse> {
    return new Promise<SftpVersionResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.versionWaiter = null;
        reject(new SftpUnavailableError('The SFTP subsystem did not answer INIT'));
      }, START_TIMEOUT_MS);
      timer.unref?.();
      this.versionWaiter = { resolve, reject, timer };
    });
  }

  private async send(packet: Uint8Array): Promise<void> {
    const proc = this.proc;
    if (proc === null || this.closed) {
      throw new SftpUnavailableError('SFTP session is closed');
    }
    try {
      proc.stdin.write(packet);
      await proc.stdin.flush();
    } catch (error) {
      throw new SftpUnavailableError(
        `Unable to write to the SFTP subsystem: ${errorMessage(error)}`,
      );
    }
  }

  private async readStdout(proc: Subprocess<'pipe', 'pipe', 'pipe'>): Promise<void> {
    const reader = proc.stdout.getReader();
    try {
      while (!this.closed) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value === undefined) {
          continue;
        }
        this.framer.push(value);
        this.drainResponses();
      }
    } catch (error) {
      this.fail(new SftpUnavailableError(`SFTP stream failed: ${errorMessage(error)}`));
      return;
    }
    await Promise.race([this.stderrDone, Bun.sleep(500)]);
    this.fail(new SftpUnavailableError(this.closeMessage()));
  }

  private async readStderr(proc: Subprocess<'pipe', 'pipe', 'pipe'>): Promise<void> {
    const decoder = new TextDecoder();
    try {
      const reader = proc.stderr.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value === undefined) {
          continue;
        }
        this.stderrText = (this.stderrText + decoder.decode(value, { stream: true })).slice(
          -STDERR_LIMIT,
        );
      }
      this.stderrText = (this.stderrText + decoder.decode()).slice(-STDERR_LIMIT);
    } catch {}
  }

  private drainResponses(): void {
    try {
      while (true) {
        const frame = this.framer.next();
        if (frame === null) {
          return;
        }
        this.dispatch(frame);
      }
    } catch (error) {
      this.fail(new SftpUnavailableError(`SFTP protocol error: ${errorMessage(error)}`));
    }
  }

  private dispatch(frame: SftpFrame): void {
    const response = decodeSftpPacket(frame);
    if (response.type === 'VERSION') {
      const waiter = this.versionWaiter;
      this.versionWaiter = null;
      if (waiter !== null) {
        clearTimeout(waiter.timer);
        waiter.resolve(response);
      }
      return;
    }
    const entry = this.pending.get(response.id);
    if (entry === undefined) {
      return;
    }
    this.settle(response.id);
    if (response.type === 'STATUS' && response.status !== SFTP_STATUS.OK) {
      const message = response.message.length > 0 ? response.message : `${entry.context} failed`;
      const error = sftpStatusError(response.status, message);
      entry.reject(error);
      if (error instanceof SftpUnavailableError) {
        this.fail(error);
      }
      return;
    }
    entry.resolve(response);
  }

  private settle(id: number): void {
    const entry = this.pending.get(id);
    if (entry === undefined) {
      return;
    }
    this.pending.delete(id);
    clearTimeout(entry.timer);
    this.releaseSlot();
  }

  private async acquireSlot(): Promise<void> {
    if (this.pending.size < MAX_IN_FLIGHT) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  private releaseSlot(): void {
    const waiter = this.waiters.shift();
    if (waiter !== undefined) {
      waiter();
    }
  }

  private allocateId(): number {
    for (let attempt = 0; attempt < MAX_IN_FLIGHT + 1; attempt += 1) {
      const id = this.nextId;
      this.nextId = id >= MAX_REQUEST_ID ? 1 : id + 1;
      if (!this.pending.has(id)) {
        return id;
      }
    }
    throw new SftpUnavailableError('SFTP request identifiers are exhausted');
  }

  private fail(error: Error): void {
    if (this.closed) {
      return;
    }
    this.teardown(error);
    try {
      this.proc?.kill();
    } catch {}
  }

  private teardown(error: Error): void {
    this.closed = true;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
    for (const waiter of this.waiters.splice(0)) {
      waiter();
    }
    const version = this.versionWaiter;
    this.versionWaiter = null;
    if (version !== null) {
      clearTimeout(version.timer);
      version.reject(error);
    }
  }

  private closeMessage(): string {
    const detail = this.stderrText.trim();
    return detail.length > 0
      ? `SFTP subsystem closed: ${detail.slice(0, 400)}`
      : 'SFTP subsystem closed unexpectedly';
  }
}
