import { closeSync, mkdirSync, openSync, unlinkSync, writeSync } from 'node:fs';
import path from 'node:path';
import type {
  ProcessJobReadResult,
  ProcessJobRecord,
  ProcessJobRegistry,
  ProcessJobStartInput,
  ProcessJobStatus,
  ProcessJobStreams,
  ProcessJobTarget,
} from '../../domain/process-job.ts';
import { dockerProcessBackend } from './docker-process-backend.ts';
import { hostProcessBackend, type ProcessSpawnBackend } from './process-job-backend.ts';
import { createSshProcessBackend } from './ssh-process-backend.ts';

const SCROLLBACK_CHARS = 1000000;
const MAX_RUNNING_PER_CWD = 16;
const MAX_SETTLED_UNNAMED_PER_ORG = 200;
const MAX_OUTPUT_FILE_BYTES = 64 * 1024 * 1024;
type DataListener = (chunk: string) => void;
type ExitListener = (code: number | null) => void;
interface LiveJob {
  record: ProcessJobRecord;
  proc: Bun.Subprocess;
  terminal: Bun.Terminal | null;
  scrollback: CharBuffer;
  stdout: CharBuffer;
  stderr: CharBuffer;
  stdoutHead: CharBuffer;
  stderrHead: CharBuffer;
  stdoutTotal: number;
  stderrTotal: number;
  outputFd: number | null;
  outputBytes: number;
  outputTruncated: boolean;
  totalAppended: number;
  settled: boolean;
  dataListeners: Set<DataListener>;
  exitListeners: Set<ExitListener>;
}
/**
 * Chunked string buffer with a fixed character cap. Appends stay O(1) amortized
 * instead of re-copying and slicing a multi-megabyte string on every chunk —
 * large `rg`/`grep` floods used to block the event loop for seconds.
 */
class CharBuffer {
  private chunks: string[] = [];
  private start = 0;
  private size = 0;
  private readonly limit: number;
  private readonly edge: 'head' | 'tail';
  constructor(limit: number, edge: 'head' | 'tail') {
    this.limit = limit;
    this.edge = edge;
  }
  get length(): number {
    return this.size;
  }
  append(text: string): void {
    if (text.length === 0 || this.limit <= 0) {
      return;
    }
    if (this.edge === 'head') {
      const room = this.limit - this.size;
      if (room <= 0) {
        return;
      }
      const kept = text.length <= room ? text : text.slice(0, room);
      this.chunks.push(kept);
      this.size += kept.length;
      return;
    }
    if (text.length >= this.limit) {
      this.chunks = [text.slice(text.length - this.limit)];
      this.start = 0;
      this.size = this.limit;
      return;
    }
    this.chunks.push(text);
    this.size += text.length;
    while (this.size > this.limit) {
      const first = this.chunks[this.start];
      if (first === undefined) {
        this.start = 0;
        this.size = 0;
        this.chunks = [];
        return;
      }
      const excess = this.size - this.limit;
      if (first.length <= excess) {
        this.size -= first.length;
        this.start += 1;
      } else {
        this.chunks[this.start] = first.slice(excess);
        this.size -= excess;
      }
    }
    if (this.start > 64 && this.start * 2 > this.chunks.length) {
      this.chunks = this.chunks.slice(this.start);
      this.start = 0;
    }
  }
  toString(): string {
    if (this.size === 0) {
      return '';
    }
    if (this.start === 0 && this.chunks.length === 1) {
      return this.chunks[0] ?? '';
    }
    return this.chunks.slice(this.start).join('');
  }
  sliceFrom(offset: number): string {
    if (offset <= 0) {
      return this.toString();
    }
    if (offset >= this.size) {
      return '';
    }
    let skip = offset;
    const parts: string[] = [];
    for (let i = this.start; i < this.chunks.length; i += 1) {
      const chunk = this.chunks[i] ?? '';
      if (skip >= chunk.length) {
        skip -= chunk.length;
        continue;
      }
      parts.push(skip > 0 ? chunk.slice(skip) : chunk);
      skip = 0;
    }
    return parts.join('');
  }
}
function writeJobOutput(job: LiveJob, chunk: string): void {
  if (job.outputFd === null || job.outputTruncated) {
    return;
  }
  try {
    const bytes = Buffer.byteLength(chunk, 'utf8');
    if (job.outputBytes + bytes > MAX_OUTPUT_FILE_BYTES) {
      writeSync(
        job.outputFd,
        `\n… output truncated after ${job.outputBytes} bytes (limit ${MAX_OUTPUT_FILE_BYTES} bytes) …\n`,
      );
      job.outputTruncated = true;
      return;
    }
    writeSync(job.outputFd, chunk);
    job.outputBytes += bytes;
  } catch {
    job.outputFd = null;
  }
}
function closeJobOutput(job: LiveJob): void {
  if (job.outputFd === null) {
    return;
  }
  try {
    closeSync(job.outputFd);
  } catch {}
  job.outputFd = null;
}
function removeJobOutput(job: LiveJob): void {
  closeJobOutput(job);
  if (job.record.outputFile === undefined) {
    return;
  }
  try {
    unlinkSync(job.record.outputFile);
  } catch {}
}
function pushChunk(job: LiveJob, chunk: string, stream: 'stdout' | 'stderr' = 'stdout'): void {
  if (chunk.length === 0) {
    return;
  }
  writeJobOutput(job, chunk);
  job.scrollback.append(chunk);
  if (stream === 'stderr') {
    job.stderr.append(chunk);
    job.stderrHead.append(chunk);
    job.stderrTotal += chunk.length;
  } else {
    job.stdout.append(chunk);
    job.stdoutHead.append(chunk);
    job.stdoutTotal += chunk.length;
  }
  job.totalAppended += chunk.length;
  for (const listener of job.dataListeners) {
    listener(chunk);
  }
}
function settle(job: LiveJob, status: ProcessJobStatus, code: number | null): void {
  if (job.settled) {
    return;
  }
  job.settled = true;
  closeJobOutput(job);
  job.record = { ...job.record, status, exitCode: code };
  for (const listener of job.exitListeners) {
    listener(code);
  }
}
export interface ProcessJobRegistryOptions {
  sshRuntimeDir?: string;
}
function defaultBackendFor(
  sshBackend: ProcessSpawnBackend,
  target?: ProcessJobTarget,
): ProcessSpawnBackend {
  if (target?.kind === 'container') {
    return dockerProcessBackend;
  }
  if (target?.kind === 'ssh') {
    return sshBackend;
  }
  return hostProcessBackend;
}
function nameKey(orgId: string | undefined, name: string): string {
  return `${orgId ?? ''}\u0000${name}`;
}
export function createProcessJobRegistry(
  backendFor?: (target?: ProcessJobTarget) => ProcessSpawnBackend,
  options: ProcessJobRegistryOptions = {},
): ProcessJobRegistry {
  const sshBackend = createSshProcessBackend(
    options.sshRuntimeDir === undefined ? {} : { runtimeDir: options.sshRuntimeDir },
  );
  const backendOf =
    backendFor ?? ((target?: ProcessJobTarget) => defaultBackendFor(sshBackend, target));
  const byId = new Map<string, LiveJob>();
  const byName = new Map<string, string>();
  function runningInCwd(cwd: string): number {
    let count = 0;
    for (const job of byId.values()) {
      if (job.record.cwd === cwd && job.record.status === 'running') {
        count += 1;
      }
    }
    return count;
  }
  function snapshot(record: ProcessJobRecord): ProcessJobRecord {
    return { ...record };
  }
  function pruneSettled(
    jobsById: Map<string, LiveJob>,
    namesById: Map<string, string>,
    orgId: string | undefined,
  ): void {
    const settled: LiveJob[] = [];
    for (const job of jobsById.values()) {
      if (job.record.orgId !== orgId || job.record.status === 'running') {
        continue;
      }
      if (job.record.name !== undefined) {
        continue;
      }
      settled.push(job);
    }
    if (settled.length <= MAX_SETTLED_UNNAMED_PER_ORG) {
      return;
    }
    settled.sort((a, b) => a.record.createdAt.localeCompare(b.record.createdAt));
    for (const stale of settled.slice(0, settled.length - MAX_SETTLED_UNNAMED_PER_ORG)) {
      jobsById.delete(stale.record.id);
      if (stale.record.name !== undefined) {
        const key = nameKey(stale.record.orgId, stale.record.name);
        if (namesById.get(key) === stale.record.id) {
          namesById.delete(key);
        }
      }
      dispose(stale);
    }
  }
  function dispose(job: LiveJob): void {
    try {
      if (job.record.status === 'running') {
        backendOf(job.record.target).kill(job.record, job.proc);
      } else if (job.terminal && !job.proc.killed) {
        job.proc.kill();
      }
      if (job.terminal && !job.terminal.closed) {
        job.terminal.close();
      }
    } catch {}
    removeJobOutput(job);
    job.dataListeners.clear();
    job.exitListeners.clear();
  }
  return {
    start(input: ProcessJobStartInput): ProcessJobRecord {
      const cwd = path.resolve(input.cwd);
      if (runningInCwd(cwd) >= MAX_RUNNING_PER_CWD) {
        throw new Error('too many running process jobs');
      }
      if (input.name !== undefined) {
        const key = nameKey(input.orgId, input.name);
        if (byName.has(key)) {
          throw new Error(`session name already in use: ${input.name}`);
        }
      }
      const id = crypto.randomUUID();
      const outputFile =
        input.outputDir === undefined ? undefined : path.resolve(input.outputDir, `${id}.log`);
      let outputFd: number | null = null;
      if (outputFile !== undefined) {
        mkdirSync(path.dirname(outputFile), { recursive: true });
        outputFd = openSync(outputFile, 'w');
      }
      const record: ProcessJobRecord = {
        id,
        cwd,
        mode: input.mode,
        title: input.title ?? (input.command || 'Terminal'),
        command: input.command,
        status: 'running',
        exitCode: null,
        createdAt: new Date().toISOString(),
        ...(outputFile === undefined ? {} : { outputFile }),
        ...(input.orgId === undefined ? {} : { orgId: input.orgId }),
        ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
        ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.origin === undefined ? {} : { origin: input.origin }),
        ...(input.notifyOnExit === true ? { notifyOnExit: true } : {}),
        ...(input.process === undefined ? {} : { target: input.process }),
      };
      let job: LiveJob | undefined;
      const cleanupOutput = (): void => {
        if (outputFd !== null) {
          try {
            closeSync(outputFd);
          } catch {}
          outputFd = null;
        }
        if (outputFile !== undefined) {
          try {
            unlinkSync(outputFile);
          } catch {}
        }
      };
      let proc: Bun.Subprocess;
      try {
        proc = backendOf(input.process).start({
          ...input,
          record,
          onData: (chunk, stream) => {
            if (job) {
              pushChunk(job, chunk, stream);
            }
          },
          onExit: (code) => {
            if (job) {
              settle(job, 'exited', code);
            }
          },
        });
      } catch (error) {
        cleanupOutput();
        throw error;
      }
      if (input.mode === 'pty' && !proc.terminal) {
        try {
          proc.kill();
        } catch {}
        cleanupOutput();
        throw new Error('Bun.spawn did not attach a terminal');
      }
      job = {
        record,
        proc,
        terminal: proc.terminal ?? null,
        scrollback: new CharBuffer(SCROLLBACK_CHARS, 'tail'),
        stdout: new CharBuffer(SCROLLBACK_CHARS, 'tail'),
        stderr: new CharBuffer(SCROLLBACK_CHARS, 'tail'),
        stdoutHead: new CharBuffer(SCROLLBACK_CHARS, 'head'),
        stderrHead: new CharBuffer(SCROLLBACK_CHARS, 'head'),
        stdoutTotal: 0,
        stderrTotal: 0,
        outputFd,
        outputBytes: 0,
        outputTruncated: false,
        totalAppended: 0,
        settled: false,
        dataListeners: new Set(),
        exitListeners: new Set(),
      };
      byId.set(id, job);
      if (input.name !== undefined) {
        byName.set(nameKey(input.orgId, input.name), id);
      }
      pruneSettled(byId, byName, input.orgId);
      return snapshot(job.record);
    },
    get(id): ProcessJobRecord | null {
      const job = byId.get(id);
      return job ? snapshot(job.record) : null;
    },
    getByName(orgId, name): ProcessJobRecord | null {
      const id = byName.get(nameKey(orgId, name));
      if (id === undefined) {
        return null;
      }
      const job = byId.get(id);
      return job ? snapshot(job.record) : null;
    },
    list(filter): ProcessJobRecord[] {
      return [...byId.values()]
        .filter((job) => {
          if (filter?.cwd !== undefined && job.record.cwd !== path.resolve(filter.cwd)) {
            return false;
          }
          if (filter?.orgId !== undefined && job.record.orgId !== filter.orgId) {
            return false;
          }
          if (filter?.mode !== undefined && job.record.mode !== filter.mode) {
            return false;
          }
          if (filter?.name !== undefined && job.record.name !== filter.name) {
            return false;
          }
          return true;
        })
        .map((job) => snapshot(job.record))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    read(id, opts): ProcessJobReadResult | null {
      const job = byId.get(id);
      if (!job) {
        return null;
      }
      const since = Math.max(0, opts?.since ?? 0);
      const dropped = job.totalAppended - job.scrollback.length;
      if (since <= dropped) {
        return {
          text: job.scrollback.toString(),
          nextSince: job.totalAppended,
          truncated: since < dropped,
        };
      }
      return {
        text: job.scrollback.sliceFrom(since - dropped),
        nextSince: job.totalAppended,
        truncated: false,
      };
    },
    readStreams(id): ProcessJobStreams | null {
      const job = byId.get(id);
      if (!job) {
        return null;
      }
      return {
        stdout: job.stdout.toString(),
        stderr: job.stderr.toString(),
        stdoutHead: job.stdoutHead.toString(),
        stderrHead: job.stderrHead.toString(),
        stdoutTotal: job.stdoutTotal,
        stderrTotal: job.stderrTotal,
      };
    },
    write(id, data): boolean {
      const job = byId.get(id);
      if (job?.record.status !== 'running') {
        return false;
      }
      try {
        if (job.terminal) {
          if (job.terminal.closed) {
            return false;
          }
          job.terminal.write(data);
          return true;
        }
        const stdin = job.proc.stdin;
        if (stdin === null || stdin === undefined || typeof stdin === 'number') {
          return false;
        }
        stdin.write(data);
        return true;
      } catch {
        return false;
      }
    },
    rename(id, name): boolean {
      const job = byId.get(id);
      const trimmed = name.trim();
      if (!job || trimmed === '') {
        return false;
      }
      const nextKey = nameKey(job.record.orgId, trimmed);
      const owner = byName.get(nextKey);
      if (owner !== undefined && owner !== id) {
        throw new Error(`session name already in use: ${trimmed}`);
      }
      if (job.record.name !== undefined) {
        const prevKey = nameKey(job.record.orgId, job.record.name);
        if (byName.get(prevKey) === id) {
          byName.delete(prevKey);
        }
      }
      byName.set(nextKey, id);
      job.record = { ...job.record, name: trimmed, title: trimmed };
      return true;
    },
    resize(id, cols, rows): boolean {
      const job = byId.get(id);
      if (job?.record.status !== 'running' || !job.terminal) {
        return false;
      }
      if (
        !Number.isFinite(cols) ||
        !Number.isFinite(rows) ||
        cols < 2 ||
        rows < 1 ||
        job.terminal.closed
      ) {
        return false;
      }
      job.terminal.resize(Math.floor(cols), Math.floor(rows));
      return true;
    },
    subscribe(id, onData, onExit): (() => void) | null {
      const job = byId.get(id);
      if (!job) {
        return null;
      }
      job.dataListeners.add(onData);
      if (onExit) {
        job.exitListeners.add(onExit);
      }
      return () => {
        job.dataListeners.delete(onData);
        if (onExit) {
          job.exitListeners.delete(onExit);
        }
      };
    },
    kill(id): boolean {
      const job = byId.get(id);
      if (job?.record.status !== 'running') {
        return false;
      }
      try {
        backendOf(job.record.target).kill(job.record, job.proc);
        if (job.terminal && !job.terminal.closed) {
          job.terminal.close();
        }
      } catch {
        return false;
      }
      settle(job, 'killed', null);
      return true;
    },
    delete(id): boolean {
      const job = byId.get(id);
      if (!job) {
        return false;
      }
      byId.delete(id);
      if (job.record.name !== undefined) {
        const key = nameKey(job.record.orgId, job.record.name);
        if (byName.get(key) === id) {
          byName.delete(key);
        }
      }
      dispose(job);
      return true;
    },
    reapOrg(orgId: string): number {
      let reaped = 0;
      for (const [id, job] of [...byId.entries()]) {
        if (job.record.orgId !== orgId) {
          continue;
        }
        byId.delete(id);
        if (job.record.name !== undefined) {
          const key = nameKey(orgId, job.record.name);
          if (byName.get(key) === id) {
            byName.delete(key);
          }
        }
        dispose(job);
        reaped += 1;
      }
      return reaped;
    },
  };
}
