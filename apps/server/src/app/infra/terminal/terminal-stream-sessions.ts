import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import type {
  OpenTerminalStreamInput,
  TerminalDataListener,
  TerminalExitListener,
  TerminalScrollback,
  TerminalSessionListOptions,
  TerminalStreamHandle,
} from '../../domain/terminal/terminal-session.port.ts';

const STREAM_SCROLLBACK_CHARS = 1_000_000;
const MAX_SETTLED_STREAMS_PER_ORG = 20;

interface StreamSession {
  record: TerminalSessionRecord;
  scrollback: string;
  totalAppended: number;
  dataListeners: Set<TerminalDataListener>;
  exitListeners: Set<TerminalExitListener>;
  settled: boolean;
  onStop?: () => void;
}

export interface TerminalStreamCallbacks {
  onChanged(sessionId: string): void;
  onRemoved(orgId: string, sessionId: string): void;
}

function appendScrollback(current: string, chunk: string): string {
  const next = current + chunk;
  if (next.length <= STREAM_SCROLLBACK_CHARS) {
    return next;
  }
  return next.slice(next.length - STREAM_SCROLLBACK_CHARS);
}

export class TerminalStreamSessions {
  private readonly streams = new Map<string, StreamSession>();

  constructor(private readonly callbacks: TerminalStreamCallbacks) {}

  open(input: OpenTerminalStreamInput): TerminalStreamHandle {
    const orgId = input.orgId.trim();
    if (orgId === '') {
      throw new Error('Terminal stream session requires a non-empty orgId');
    }
    this.pruneSettled(orgId);
    const id = crypto.randomUUID();
    const record: TerminalSessionRecord = {
      id,
      projectId: '',
      title: this.resolveTitle(orgId, input.title),
      cwd: input.cwd,
      createdAt: new Date().toISOString(),
      archivedAt: null,
      exitCode: null,
      exited: false,
      origin: input.origin,
      orgId,
      ...(input.readOnly === false ? {} : { readOnly: true }),
    };
    const stream: StreamSession = {
      record,
      scrollback: '',
      totalAppended: 0,
      dataListeners: new Set(),
      exitListeners: new Set(),
      settled: false,
      ...(input.onStop === undefined ? {} : { onStop: input.onStop }),
    };
    this.streams.set(id, stream);
    this.callbacks.onChanged(id);
    return {
      id,
      append: (chunk) => this.append(id, chunk),
      finish: (exitCode) => this.finish(id, exitCode),
    };
  }

  listAll(orgId?: string, options: TerminalSessionListOptions = {}): TerminalSessionRecord[] {
    const includeArchived = options.includeArchived === true;
    const records: TerminalSessionRecord[] = [];
    for (const stream of this.streams.values()) {
      if (orgId !== undefined && (!stream.record.orgId || stream.record.orgId !== orgId)) {
        continue;
      }
      if (!includeArchived && stream.record.archivedAt !== null) {
        continue;
      }
      records.push({ ...stream.record });
    }
    return records;
  }

  get(sessionId: string): TerminalSessionRecord | null {
    const stream = this.streams.get(sessionId);
    return stream === undefined ? null : { ...stream.record };
  }

  has(sessionId: string): boolean {
    return this.streams.has(sessionId);
  }

  rename(sessionId: string, title: string): boolean | null {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) {
      return null;
    }
    const trimmed = title.trim();
    if (trimmed === '') {
      return false;
    }
    stream.record = { ...stream.record, title: trimmed };
    this.callbacks.onChanged(sessionId);
    return true;
  }

  subscribe(
    sessionId: string,
    onData: TerminalDataListener,
    onExit?: TerminalExitListener,
  ): (() => void) | null {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) {
      return null;
    }
    if (stream.settled) {
      onExit?.(stream.record.exitCode);
      return () => {};
    }
    stream.dataListeners.add(onData);
    if (onExit !== undefined) {
      stream.exitListeners.add(onExit);
    }
    return () => {
      stream.dataListeners.delete(onData);
      if (onExit !== undefined) {
        stream.exitListeners.delete(onExit);
      }
    };
  }

  scrollback(sessionId: string): TerminalScrollback | null {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) {
      return null;
    }
    return {
      text: stream.scrollback,
      truncated: stream.totalAppended > stream.scrollback.length,
    };
  }

  archive(sessionId: string): boolean | null {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) {
      return null;
    }
    if (!stream.settled) {
      this.stop(sessionId);
    }
    stream.record = {
      ...stream.record,
      archivedAt: stream.record.archivedAt ?? new Date().toISOString(),
    };
    this.callbacks.onChanged(sessionId);
    return true;
  }

  unarchive(sessionId: string): boolean | null {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) {
      return null;
    }
    stream.record = { ...stream.record, archivedAt: null };
    this.callbacks.onChanged(sessionId);
    return true;
  }

  stop(sessionId: string): boolean | null {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) {
      return null;
    }
    if (stream.settled || stream.onStop === undefined) {
      return false;
    }
    stream.onStop();
    return true;
  }

  stopAll(): void {
    for (const [sessionId, stream] of [...this.streams.entries()]) {
      if (!stream.settled) {
        try {
          stream.onStop?.();
        } catch {}
      }
      stream.dataListeners.clear();
      stream.exitListeners.clear();
      this.streams.delete(sessionId);
    }
  }

  delete(sessionId: string): boolean | null {
    const stream = this.streams.get(sessionId);
    if (stream === undefined) {
      return null;
    }
    this.remove(sessionId, stream, !stream.settled);
    return true;
  }

  private remove(sessionId: string, stream: StreamSession, stop: boolean): void {
    this.streams.delete(sessionId);
    if (stop) {
      stream.onStop?.();
    }
    stream.dataListeners.clear();
    stream.exitListeners.clear();
    this.callbacks.onRemoved(stream.record.orgId ?? '', sessionId);
  }

  private pruneSettled(orgId: string): void {
    const settled = [...this.streams.entries()]
      .filter(
        ([, stream]) =>
          stream.record.orgId === orgId && stream.settled && stream.record.archivedAt === null,
      )
      .sort(([, left], [, right]) => left.record.createdAt.localeCompare(right.record.createdAt));
    while (settled.length >= MAX_SETTLED_STREAMS_PER_ORG) {
      const oldest = settled.shift();
      if (oldest === undefined) {
        return;
      }
      this.remove(oldest[0], oldest[1], false);
    }
  }

  private append(sessionId: string, chunk: string): void {
    const stream = this.streams.get(sessionId);
    if (stream === undefined || stream.settled || chunk.length === 0) {
      return;
    }
    stream.scrollback = appendScrollback(stream.scrollback, chunk);
    stream.totalAppended += chunk.length;
    for (const listener of [...stream.dataListeners]) {
      try {
        listener(chunk);
      } catch {}
    }
  }

  private finish(sessionId: string, exitCode: number | null): void {
    const stream = this.streams.get(sessionId);
    if (stream === undefined || stream.settled) {
      return;
    }
    stream.settled = true;
    stream.record = { ...stream.record, exited: true, exitCode };
    for (const listener of [...stream.exitListeners]) {
      try {
        listener(exitCode);
      } catch {}
    }
    this.callbacks.onChanged(sessionId);
  }

  private resolveTitle(orgId: string, title: string): string {
    const base = title.trim() || 'Terminal';
    const taken = new Set(this.listAll(orgId).map((record) => record.title));
    let candidate = base;
    let suffix = 2;
    while (taken.has(candidate)) {
      candidate = `${base} ${suffix}`;
      suffix += 1;
    }
    return candidate;
  }
}
