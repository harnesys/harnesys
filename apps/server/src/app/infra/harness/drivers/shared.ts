export class AsyncQueue<T> {
  private readonly items: T[] = [];
  private readonly waiters: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;

  push(item: T): void {
    if (this.closed) {
      return;
    }
    const waiter = this.waiters.shift();
    if (waiter !== undefined) {
      waiter({ value: item, done: false });
      return;
    }
    this.items.push(item);
  }

  clear(): void {
    this.items.length = 0;
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.items.length = 0;
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined as never, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item !== undefined) {
          return Promise.resolve({ value: item, done: false });
        }
        if (this.closed) {
          return Promise.resolve({ value: undefined as never, done: true });
        }
        return new Promise<IteratorResult<T>>((resolve) => {
          this.waiters.push(resolve);
        });
      },
      return: () => Promise.resolve({ value: undefined as never, done: true }),
    };
  }
}

export interface ChildProcessOptions {
  cwd: string;
  env: Record<string, string>;
  onLine: (line: string) => void;
  onExit?: (code: number) => void;
}

const MAX_STDERR_CHARS = 8192;
const MAX_LINE_CHARS = 16 * 1024 * 1024;

export class ChildLineProcess {
  readonly proc: Bun.Subprocess<'pipe', 'pipe', 'pipe'>;
  private stderrTail = '';
  private streamError: Error | null = null;
  private terminating = false;
  private stdoutTask: Promise<void>;
  private stderrTask: Promise<void>;
  private exitTask: Promise<number>;

  constructor(argv: string[], options: ChildProcessOptions) {
    this.proc = Bun.spawn(argv, {
      cwd: options.cwd,
      env: options.env,
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    this.stdoutTask = this.pumpStdout(options.onLine);
    this.stderrTask = this.pumpStderr();
    this.exitTask = this.proc.exited.then((code) => {
      if (!this.terminating) {
        options.onExit?.(code);
      }
      return code;
    });
    this.exitTask.catch(() => undefined);
  }

  get exited(): Promise<number> {
    return this.exitTask;
  }

  get readError(): Error | null {
    return this.streamError;
  }

  writeRaw(text: string): void {
    try {
      const written = this.proc.stdin.write(text);
      if (written instanceof Promise) {
        void written.catch(() => undefined);
      }
      const flushed = this.proc.stdin.flush?.();
      if (flushed instanceof Promise) {
        void flushed.catch(() => undefined);
      }
    } catch (error) {
      this.streamError = error instanceof Error ? error : new Error(String(error));
    }
  }

  writeLine(value: unknown): void {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    this.writeRaw(`${text}\n`);
  }

  stderrText(): string {
    return this.stderrTail;
  }

  async terminate(graceMs = 1500): Promise<void> {
    if (this.terminating) {
      await this.exitTask.catch(() => undefined);
      return;
    }
    this.terminating = true;
    try {
      const ended = this.proc.stdin.end?.();
      if (ended instanceof Promise) {
        void ended.catch(() => undefined);
      }
    } catch {}
    try {
      this.proc.kill('SIGTERM');
    } catch {}
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), graceMs);
    });
    const exited = await Promise.race([
      this.exitTask.then(
        () => true,
        () => true,
      ),
      timeout,
    ]);
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (!exited) {
      try {
        this.proc.kill('SIGKILL');
      } catch {}
      await this.exitTask.catch(() => undefined);
    }
    await Promise.allSettled([this.stdoutTask, this.stderrTask]);
  }

  private async pumpStdout(onLine: (line: string) => void): Promise<void> {
    const reader = this.proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        if (buffer.length > MAX_LINE_CHARS) {
          buffer = buffer.slice(-MAX_LINE_CHARS);
          this.streamError = new Error('child stdout line exceeded limit');
        }
        let newline = buffer.indexOf('\n');
        while (newline !== -1) {
          const raw = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          this.deliverLine(raw, onLine);
          newline = buffer.indexOf('\n');
        }
      }
      buffer += decoder.decode();
      this.deliverLine(buffer, onLine);
    } catch (error) {
      this.streamError = error instanceof Error ? error : new Error(String(error));
    } finally {
      try {
        await reader.cancel();
      } catch {}
    }
  }

  private deliverLine(raw: string, onLine: (line: string) => void): void {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.trim().length === 0) {
      return;
    }
    try {
      onLine(line);
    } catch (error) {
      this.streamError = error instanceof Error ? error : new Error(String(error));
    }
  }

  private async pumpStderr(): Promise<void> {
    const reader = this.proc.stderr.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        this.stderrTail = (this.stderrTail + decoder.decode(value, { stream: true })).slice(
          -MAX_STDERR_CHARS,
        );
      }
      this.stderrTail = (this.stderrTail + decoder.decode()).slice(-MAX_STDERR_CHARS);
    } catch {
      // stderr is diagnostic only.
    } finally {
      try {
        await reader.cancel();
      } catch {}
    }
  }
}
