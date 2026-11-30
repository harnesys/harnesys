export interface SshProcessResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface SshProcessOptions {
  env?: Record<string, string>;
  stdin?: string;
  timeoutMs: number;
  maxOutputBytes?: number;
}

const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024;
const KILLED_EXIT_CODE = 255;

interface OutputBudget {
  remaining: number;
}

type SpawnedProcess = ReturnType<typeof Bun.spawn>;

interface SpawnSuccess {
  proc: SpawnedProcess;
}

interface SpawnFailure {
  failure: SshProcessResult;
}

async function readCapped(
  stream: ReadableStream<Uint8Array> | undefined,
  budget: OutputBudget,
): Promise<string> {
  if (stream === undefined) {
    return '';
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (budget.remaining > 0) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value.length > budget.remaining) {
      chunks.push(value.subarray(0, budget.remaining));
      budget.remaining = 0;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    budget.remaining -= value.length;
  }
  if (budget.remaining === 0) {
    await reader.cancel();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
}

function spawnSsh(
  argv: readonly string[],
  options: SshProcessOptions,
): SpawnSuccess | SpawnFailure {
  try {
    const proc = Bun.spawn([...argv], {
      env: { ...process.env, ...options.env },
      stdin: options.stdin === undefined ? 'ignore' : 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    return { proc };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      failure: {
        code: KILLED_EXIT_CODE,
        stdout: '',
        stderr: `spawn ${argv[0] ?? 'ssh'}: ${message}`,
        timedOut: false,
      },
    };
  }
}

function pipeStdin(proc: SpawnedProcess, stdin: string | undefined): void {
  if (stdin === undefined) {
    return;
  }
  const sink = proc.stdin;
  if (typeof sink === 'object' && sink !== null) {
    sink.write(stdin);
    sink.end();
  }
}

interface ExitOutcome {
  code: number | null;
  timedOut: boolean;
}

async function waitForExit(proc: SpawnedProcess, timeoutMs: number): Promise<ExitOutcome> {
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, timeoutMs);
  const code = await proc.exited;
  clearTimeout(timer);
  return { code, timedOut };
}

function asStream(
  stream: number | ReadableStream<Uint8Array> | undefined,
): ReadableStream<Uint8Array> | undefined {
  return typeof stream === 'object' && stream !== null ? stream : undefined;
}

export async function runSshProcess(
  argv: readonly string[],
  options: SshProcessOptions,
): Promise<SshProcessResult> {
  const spawned = spawnSsh(argv, options);
  if ('failure' in spawned) {
    return spawned.failure;
  }
  const proc = spawned.proc;
  const budget: OutputBudget = {
    remaining: options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
  };
  const stdoutPromise = readCapped(asStream(proc.stdout), budget);
  const stderrPromise = readCapped(asStream(proc.stderr), budget);
  pipeStdin(proc, options.stdin);
  const exit = await waitForExit(proc, options.timeoutMs);
  const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
  if (exit.timedOut) {
    return {
      code: KILLED_EXIT_CODE,
      stdout,
      stderr: `${stderr}\nssh: command timed out after ${options.timeoutMs} ms`,
      timedOut: true,
    };
  }
  return { code: exit.code ?? KILLED_EXIT_CODE, stdout, stderr, timedOut: false };
}
