import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isTerminalEvalStreamEvent } from '@harnesys/contracts';
import type { EvalStreamEvent } from '../../../domain/eval/eval-events.ts';
import {
  type CliTextRedaction,
  collectAuthSecretValues,
  sanitizeCliErrorText,
} from '../cli-text-redaction.ts';
import {
  type ExternalCliCancelReason,
  ExternalCliDriver,
  type ExternalCliEnvironment,
  type ExternalCliExit,
  type ExternalCliHandle,
  type ExternalCliListModelsInput,
  type ExternalCliModelListResult,
  type ExternalCliProbeResult,
  type ExternalCliStartInput,
  invalidExternalCliOptionFailure,
} from '../external-cli-driver.ts';
import {
  type CliProcess,
  cancelDetachedProcess,
  collectStderrBounded,
  copyUserAuthFile,
  EVAL_CLI_STDERR_MAX_BYTES,
  isEnoentError,
  isRegularFile,
  iterateLines,
  spawnDetached,
  waitForDetachedExit,
} from '../isolated-cli-home.ts';
import {
  codexAuthRequiredEvent,
  codexExitFailure,
  createCodexParserState,
  parseCodexLine,
} from './codex-parser.ts';
import { buildCodexEnv, codexAuthPath, listCodexModels } from './codex-runtime.ts';

export { buildCodexEnv } from './codex-runtime.ts';

interface PreparedCodex {
  proc: CliProcess<'pipe'> | null;
  failure: EvalStreamEvent | null;
  redaction: CliTextRedaction;
}

export interface CodexArgvOptions {
  model?: string;
  effort?: string;
}

export function codexArgv(
  cwd: string,
  options: CodexArgvOptions | string = {},
  effort?: string,
): string[] {
  const resolved: CodexArgvOptions =
    typeof options === 'string'
      ? { model: options, ...(effort === undefined ? {} : { effort }) }
      : options;
  return [
    'codex',
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--sandbox',
    'workspace-write',
    '--ephemeral',
    '--ignore-user-config',
    '--color',
    'never',
    ...(resolved.model === undefined ? [] : ['-m', resolved.model]),
    ...(resolved.effort === undefined ? [] : ['-c', `model_reasoning_effort=${resolved.effort}`]),
    '-C',
    cwd,
    '-',
  ];
}

function codexSpawnFailure(error: unknown, redaction: CliTextRedaction): EvalStreamEvent {
  if (isEnoentError(error)) {
    return {
      type: 'run.failed',
      code: 'runner_unavailable',
      message: 'Codex CLI is not installed or not on PATH.',
    };
  }
  const detail = sanitizeCliErrorText(
    error instanceof Error ? error.message : String(error),
    300,
    redaction,
  );
  return {
    type: 'run.failed',
    code: 'runner_spawn_failed',
    message: detail.length > 0 ? `Failed to start Codex: ${detail}` : 'Failed to start Codex.',
  };
}

function writePromptToStdin(proc: CliProcess<'pipe'>, prompt: string): void {
  try {
    proc.stdin.write(prompt);
    const ended = proc.stdin.end();
    if (ended instanceof Promise) {
      void ended.catch(() => undefined);
    }
  } catch {}
}

function prepareCodexProcess(
  input: ExternalCliStartInput,
  environment?: ExternalCliEnvironment,
): PreparedCodex {
  const codexHome = join(input.paneHome, '.codex');
  const workspaceDir = input.workspaceDir ?? input.paneDir;
  let redaction: CliTextRedaction = {
    panePaths: [input.paneDir, input.paneHome, workspaceDir],
  };
  const optionFailure = invalidExternalCliOptionFailure(input, 'Codex');
  if (optionFailure !== null) {
    return { proc: null, failure: optionFailure, redaction };
  }
  try {
    mkdirSync(codexHome, { recursive: true, mode: 0o700 });
    const authSource = codexAuthPath();
    if (!isRegularFile(authSource)) {
      return { proc: null, failure: codexAuthRequiredEvent(), redaction };
    }
    const authDest = join(codexHome, 'auth.json');
    copyUserAuthFile(authSource, authDest);
    try {
      redaction = {
        ...redaction,
        secrets: collectAuthSecretValues(readFileSync(authDest, 'utf8')),
      };
    } catch {}
  } catch (error) {
    if (isEnoentError(error)) {
      return { proc: null, failure: codexAuthRequiredEvent(), redaction };
    }
    return { proc: null, failure: codexSpawnFailure(error, redaction), redaction };
  }
  try {
    const env = buildCodexEnv(input.paneHome, codexHome, environment?.pathEnv);
    const argv = codexArgv(workspaceDir, {
      ...(input.model === undefined ? {} : { model: input.model }),
      ...(input.effort === undefined ? {} : { effort: input.effort }),
    });
    if (environment?.binaryPath !== undefined && environment.binaryPath !== null) {
      argv[0] = environment.binaryPath;
    }
    const proc = spawnDetached(argv, {
      cwd: workspaceDir,
      env,
      stdin: 'pipe',
    });
    writePromptToStdin(proc, input.prompt);
    return { proc, failure: null, redaction };
  } catch (error) {
    return { proc: null, failure: codexSpawnFailure(error, redaction), redaction };
  }
}

async function* codexEventStream(
  proc: CliProcess<'pipe'>,
  exit: Promise<ExternalCliExit>,
  stderrPromise: Promise<string>,
  getCancelReason: () => ExternalCliCancelReason | null,
  redaction: CliTextRedaction,
): AsyncGenerator<EvalStreamEvent> {
  const parserState = createCodexParserState(redaction);
  let pendingTerminal: EvalStreamEvent | null = null;
  try {
    for await (const line of iterateLines(proc.stdout)) {
      for (const event of parseCodexLine(line, parserState)) {
        if (pendingTerminal !== null) {
          continue;
        }
        if (isTerminalEvalStreamEvent(event)) {
          pendingTerminal = event;
          continue;
        }
        yield event;
      }
    }
  } catch {}
  await exit;
  const stderr = await stderrPromise.catch(() => '');
  if (pendingTerminal !== null) {
    yield pendingTerminal;
    return;
  }
  const cancelReason = getCancelReason();
  if (cancelReason !== null) {
    yield { type: 'run.cancelled', reason: cancelReason };
    return;
  }
  yield codexExitFailure(stderr, redaction);
}

function createCodexHandle(prepared: PreparedCodex): ExternalCliHandle {
  if (prepared.proc === null) {
    const failure = prepared.failure;
    return {
      exit: Promise.resolve<ExternalCliExit>({ code: null, signal: null }),
      cancel: () => Promise.resolve(),
      events: (async function* () {
        if (failure !== null) {
          yield failure;
        }
      })(),
    };
  }
  const proc = prepared.proc;
  const exit = waitForDetachedExit(proc);
  const stderrPromise = collectStderrBounded(proc.stderr, EVAL_CLI_STDERR_MAX_BYTES);
  let cancelReason: ExternalCliCancelReason | null = null;
  let cancelPromise: Promise<void> | null = null;
  const cancel = (reason: ExternalCliCancelReason): Promise<void> => {
    if (cancelPromise === null) {
      cancelReason = reason;
      cancelPromise = cancelDetachedProcess(proc, exit);
    }
    return cancelPromise;
  };
  return {
    exit,
    cancel,
    events: codexEventStream(proc, exit, stderrPromise, () => cancelReason, prepared.redaction),
  };
}

export class CodexDriver extends ExternalCliDriver {
  override readonly id = 'codex';
  override readonly label = 'Codex';

  override async probe(environment?: ExternalCliEnvironment): Promise<ExternalCliProbeResult> {
    try {
      if ((environment === undefined ? Bun.which('codex') : environment.binaryPath) === null) {
        return { available: false, unavailableReason: 'binary_missing' };
      }
      if (!isRegularFile(codexAuthPath())) {
        return { available: false, unavailableReason: 'auth_missing' };
      }
      return { available: true };
    } catch {
      return { available: false, unavailableReason: 'binary_missing' };
    }
  }

  override start(
    input: ExternalCliStartInput,
    environment?: ExternalCliEnvironment,
  ): ExternalCliHandle {
    return createCodexHandle(prepareCodexProcess(input, environment));
  }

  override async listModels(
    input: ExternalCliListModelsInput,
    environment?: ExternalCliEnvironment,
  ): Promise<ExternalCliModelListResult> {
    return await listCodexModels(input, environment);
  }
}
