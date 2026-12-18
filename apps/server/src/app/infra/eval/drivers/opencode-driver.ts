import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { EvalStreamEvent } from '../../../domain/eval/eval-events.ts';
import { runBoundedCliCommand } from '../bounded-cli-command.ts';
import { type CliTextRedaction, sanitizeCliErrorText } from '../cli-text-redaction.ts';
import {
  type ExternalCliCancelReason,
  ExternalCliDriver,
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
  EVAL_CLI_STDERR_MAX_BYTES,
  isEnoentError,
  iterateLines,
  spawnDetached,
  waitForDetachedExit,
} from '../isolated-cli-home.ts';
import { mergeRedactionSecrets, seedOpencodeCredentials } from './opencode-isolation.ts';
import {
  createOpencodeParserState,
  parseOpencodeLine,
  synthesizeOpencodeTerminal,
} from './opencode-parser.ts';
import {
  buildOpencodeEnv,
  copyOpencodeConfigFiles,
  listOpencodeModels,
} from './opencode-runtime.ts';

export { buildOpencodeEnv } from './opencode-runtime.ts';

export const OPENCODE_MIN_VERSION = '2.6.1';
const OPENCODE_VERSION_TIMEOUT_MS = 5_000;
const OPENCODE_VERSION_MAX_BYTES = 4 * 1024;
const OPENCODE_VERSION_PATTERN = /(\d+)\.(\d+)\.(\d+)/;

export function parseOpencodeVersion(output: string): string | null {
  const match = OPENCODE_VERSION_PATTERN.exec(output);
  if (match === null) {
    return null;
  }
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}

export function isOpencodeVersionSupported(
  version: string,
  minimum: string = OPENCODE_MIN_VERSION,
): boolean {
  const parsedVersion = parseOpencodeVersion(version);
  const parsedMinimum = parseOpencodeVersion(minimum);
  if (parsedVersion === null || parsedMinimum === null) {
    return false;
  }
  const current = parsedVersion.split('.').map(Number);
  const required = parsedMinimum.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const currentPart = current[index] ?? 0;
    const requiredPart = required[index] ?? 0;
    if (currentPart !== requiredPart) {
      return currentPart > requiredPart;
    }
  }
  return true;
}

async function detectOpencodeVersion(): Promise<string | null> {
  try {
    const result = await runBoundedCliCommand({
      argv: ['opencode', '--version'],
      cwd: homedir(),
      env: {
        PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
        HOME: homedir(),
        TERM: 'dumb',
      },
      timeoutMs: OPENCODE_VERSION_TIMEOUT_MS,
      maxStdoutBytes: OPENCODE_VERSION_MAX_BYTES,
      maxStderrBytes: OPENCODE_VERSION_MAX_BYTES,
    });
    if (result.timedOut || result.exit.code !== 0 || result.exit.signal !== null) {
      return null;
    }
    return parseOpencodeVersion(result.stdout) ?? parseOpencodeVersion(result.stderr);
  } catch {
    return null;
  }
}

interface PreparedOpencode {
  proc: CliProcess<'ignore'> | null;
  failure: EvalStreamEvent | null;
  redaction: CliTextRedaction;
}

export interface OpencodeArgvOptions {
  model?: string;
  variant?: string;
  effort?: string;
}

function opencodeModelArg(model: string, variant: string | undefined): string {
  if (variant === undefined) {
    return model;
  }
  const base = model.split('#')[0] ?? model;
  return `${base}#${variant}`;
}

function opencodeVariantArg(options: OpencodeArgvOptions): string | undefined {
  const variant = options.variant?.trim();
  if (variant !== undefined && variant.length > 0) {
    return variant;
  }
  const effort = options.effort?.trim();
  return effort !== undefined && effort.length > 0 ? effort : undefined;
}

export function opencodeArgv(
  prompt: string,
  options: OpencodeArgvOptions | string = {},
  variant?: string,
): string[] {
  const resolved: OpencodeArgvOptions =
    typeof options === 'string'
      ? { model: options, ...(variant === undefined ? {} : { variant }) }
      : options;
  const modelArg =
    resolved.model === undefined
      ? undefined
      : opencodeModelArg(resolved.model, opencodeVariantArg(resolved));
  return [
    'opencode',
    'run',
    '--standalone',
    '--format',
    'json',
    '--auto',
    '--thinking',
    '--archived',
    ...(modelArg === undefined ? [] : ['-m', modelArg]),
    '--',
    prompt,
  ];
}

function opencodeSpawnFailure(error: unknown, redaction: CliTextRedaction): EvalStreamEvent {
  if (isEnoentError(error)) {
    return {
      type: 'run.failed',
      code: 'runner_unavailable',
      message: 'OpenCode CLI is not installed or not on PATH.',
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
    message:
      detail.length > 0 ? `Failed to start OpenCode: ${detail}` : 'Failed to start OpenCode.',
  };
}

function prepareOpencodeProcess(input: ExternalCliStartInput): PreparedOpencode {
  const configDir = join(input.paneHome, '.config', 'opencode');
  const dataHome = join(input.paneHome, '.local', 'share');
  const dataDir = join(dataHome, 'opencode');
  const cacheDir = join(input.paneHome, '.cache');
  const stateDir = join(input.paneHome, '.local', 'state');
  const tmpDir = join(input.paneDir, 'tmp');
  const workspaceDir = input.workspaceDir ?? input.paneDir;
  let redaction: CliTextRedaction = {
    panePaths: [input.paneDir, input.paneHome, workspaceDir],
  };
  const optionFailure = invalidExternalCliOptionFailure(input, 'OpenCode');
  if (optionFailure !== null) {
    return { proc: null, failure: optionFailure, redaction };
  }
  let configAllowedKeys: string[] = [];
  let configEnv: Record<string, string> = {};
  try {
    for (const dir of [configDir, dataDir, cacheDir, stateDir, tmpDir]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const configCopy = copyOpencodeConfigFiles(configDir, cacheDir);
    configAllowedKeys = configCopy.allowedEnvKeys;
    configEnv = configCopy.configEnv;
    redaction = mergeRedactionSecrets(redaction, configCopy.secretValues);
  } catch (error) {
    return { proc: null, failure: opencodeSpawnFailure(error, redaction), redaction };
  }
  try {
    const env = buildOpencodeEnv(
      input.paneHome,
      {
        OPENCODE_CONFIG_DIR: configDir,
        XDG_DATA_HOME: dataHome,
        XDG_CACHE_HOME: cacheDir,
        XDG_STATE_HOME: stateDir,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        ...configEnv,
      },
      configAllowedKeys,
    );
    redaction = mergeRedactionSecrets(
      redaction,
      seedOpencodeCredentials({ paneDir: input.paneDir, paneHome: input.paneHome, env }),
    );
    const proc = spawnDetached(
      opencodeArgv(input.prompt, {
        ...(input.model === undefined ? {} : { model: input.model }),
        ...(input.variant === undefined ? {} : { variant: input.variant }),
        ...(input.effort === undefined ? {} : { effort: input.effort }),
      }),
      {
        cwd: workspaceDir,
        env,
        stdin: 'ignore',
      },
    );
    return { proc, failure: null, redaction };
  } catch (error) {
    return { proc: null, failure: opencodeSpawnFailure(error, redaction), redaction };
  }
}

async function* opencodeEventStream(
  proc: CliProcess<'ignore'>,
  exit: Promise<ExternalCliExit>,
  stderrPromise: Promise<string>,
  getCancelReason: () => ExternalCliCancelReason | null,
  redaction: CliTextRedaction,
): AsyncGenerator<EvalStreamEvent> {
  const parserState = createOpencodeParserState(redaction);
  try {
    for await (const line of iterateLines(proc.stdout)) {
      for (const event of parseOpencodeLine(line, parserState)) {
        yield event;
      }
    }
  } catch {}
  const exitResult = await exit;
  const stderr = await stderrPromise.catch(() => '');
  const cancelReason = getCancelReason();
  if (cancelReason !== null) {
    yield { type: 'run.cancelled', reason: cancelReason };
    return;
  }
  yield synthesizeOpencodeTerminal({
    exit: exitResult,
    reason: parserState.lastStepReason,
    finalText: parserState.finalText,
    stderr,
    redaction,
  });
}

function createOpencodeHandle(prepared: PreparedOpencode): ExternalCliHandle {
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
    events: opencodeEventStream(proc, exit, stderrPromise, () => cancelReason, prepared.redaction),
  };
}

export class OpencodeDriver extends ExternalCliDriver {
  override readonly id = 'opencode';
  override readonly label = 'OpenCode';

  constructor(private readonly readVersion: () => Promise<string | null> = detectOpencodeVersion) {
    super();
  }

  override async probe(): Promise<ExternalCliProbeResult> {
    const minimumVersion = OPENCODE_MIN_VERSION;
    try {
      if (Bun.which('opencode') === null) {
        return { available: false, unavailableReason: 'binary_missing', minimumVersion };
      }
    } catch {
      return { available: false, unavailableReason: 'binary_missing', minimumVersion };
    }
    const rawVersion = await this.readVersion().catch(() => null);
    const installedVersion = rawVersion === null ? null : parseOpencodeVersion(rawVersion);
    if (installedVersion === null || !isOpencodeVersionSupported(installedVersion)) {
      return {
        available: false,
        unavailableReason: 'version_unsupported',
        minimumVersion,
        ...(installedVersion === null ? {} : { installedVersion }),
      };
    }
    return { available: true, minimumVersion, installedVersion };
  }

  override start(input: ExternalCliStartInput): ExternalCliHandle {
    return createOpencodeHandle(prepareOpencodeProcess(input));
  }

  override async listModels(
    input: ExternalCliListModelsInput,
  ): Promise<ExternalCliModelListResult> {
    return await listOpencodeModels(input);
  }
}
