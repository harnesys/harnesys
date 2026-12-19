import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { EvalRunnerModelInfo } from '@harnesys/contracts';
import {
  EVAL_CLI_MODELS_MAX_BYTES,
  EVAL_CLI_MODELS_TIMEOUT_MS,
  runBoundedCliCommand,
} from '../bounded-cli-command.ts';
import {
  type CliTextRedaction,
  collectAuthSecretValues,
  sanitizeCliErrorText,
} from '../cli-text-redaction.ts';
import {
  type ExternalCliEnvironment,
  type ExternalCliListModelsInput,
  ExternalCliModelListError,
  type ExternalCliModelListResult,
} from '../external-cli-driver.ts';
import {
  buildWhitelistedEnv,
  type CliEnvPolicy,
  copyUserAuthFile,
  EVAL_CLI_STDERR_MAX_BYTES,
  isEnoentError,
  isRegularFile,
} from '../isolated-cli-home.ts';
import { PROVIDER_ENV_BLOCKED_PREFIXES } from './provider-env-policy.ts';

const CODEX_ENV_POLICY: CliEnvPolicy = {
  allowedKeys: ['CODEX_HOME'],
  blockedPrefixes: ['CODEX_', ...PROVIDER_ENV_BLOCKED_PREFIXES],
};

export function buildCodexEnv(
  paneHome: string,
  codexHome: string,
  pathEnv?: string,
): Record<string, string> {
  return buildWhitelistedEnv(paneHome, { CODEX_HOME: codexHome }, CODEX_ENV_POLICY, pathEnv);
}

export function codexAuthPath(): string {
  return join(homedir(), '.codex', 'auth.json');
}

interface CodexCatalogModel {
  slug?: unknown;
  display_name?: unknown;
  supported_reasoning_levels?: unknown;
  default_reasoning_level?: unknown;
}

function effortValueOf(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const effort = (raw as { effort?: unknown }).effort;
  if (typeof effort !== 'string') {
    return null;
  }
  const trimmed = effort.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function pushEffort(efforts: string[], effort: string | null): void {
  if (effort !== null && !efforts.includes(effort)) {
    efforts.push(effort);
  }
}

function parseCodexEfforts(entry: CodexCatalogModel): string[] {
  const efforts: string[] = [];
  const levels = Array.isArray(entry.supported_reasoning_levels)
    ? entry.supported_reasoning_levels
    : [];
  for (const level of levels) {
    pushEffort(efforts, effortValueOf(level));
  }
  const defaultEffort =
    typeof entry.default_reasoning_level === 'string' ? entry.default_reasoning_level.trim() : '';
  pushEffort(efforts, defaultEffort.length === 0 ? null : defaultEffort);
  return efforts;
}

function parseCodexModelEntry(raw: unknown): EvalRunnerModelInfo | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const entry = raw as CodexCatalogModel;
  if (typeof entry.slug !== 'string' || entry.slug.trim().length === 0) {
    return null;
  }
  const id = entry.slug;
  const label =
    typeof entry.display_name === 'string' && entry.display_name.trim().length > 0
      ? entry.display_name
      : id;
  const efforts = parseCodexEfforts(entry);
  return {
    id,
    label,
    ...(efforts.length === 0 ? {} : { efforts }),
  };
}

export function parseCodexModels(output: string): EvalRunnerModelInfo[] {
  const parsed: unknown = JSON.parse(output);
  if (typeof parsed !== 'object' || parsed === null || !('models' in parsed)) {
    throw new Error('Codex model catalog is missing models.');
  }
  const rawModels = parsed.models;
  if (!Array.isArray(rawModels)) {
    throw new Error('Codex model catalog models is not an array.');
  }
  return rawModels
    .map(parseCodexModelEntry)
    .filter((entry): entry is EvalRunnerModelInfo => entry !== null);
}

interface PreparedCodexModelList {
  env: Record<string, string>;
  cwd: string;
  redaction: CliTextRedaction;
}

function prepareCodexModelList(
  input: ExternalCliListModelsInput,
  environment?: ExternalCliEnvironment,
): PreparedCodexModelList {
  const codexHome = join(input.paneHome, '.codex');
  let redaction: CliTextRedaction = {
    panePaths: [input.paneDir, input.paneHome],
  };
  try {
    mkdirSync(codexHome, { recursive: true, mode: 0o700 });
    const authSource = codexAuthPath();
    if (isRegularFile(authSource)) {
      const authDest = join(codexHome, 'auth.json');
      copyUserAuthFile(authSource, authDest);
      try {
        redaction = {
          ...redaction,
          secrets: collectAuthSecretValues(readFileSync(authDest, 'utf8')),
        };
      } catch {}
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ExternalCliModelListError(
      'runner_models_failed',
      sanitizeCliErrorText(message, 300, redaction),
    );
  }
  return {
    env: buildCodexEnv(input.paneHome, codexHome, environment?.pathEnv),
    cwd: input.paneDir,
    redaction,
  };
}

function unsupportedCommand(stderr: string): boolean {
  return /\b(?:unrecognized subcommand|unknown (?:command|subcommand)|no such subcommand)\b/i.test(
    stderr,
  );
}

function handleCodexModelsFailure(
  result: { stderr: string },
  redaction: CliTextRedaction,
): ExternalCliModelListResult {
  if (unsupportedCommand(result.stderr)) {
    return {
      supported: false,
      models: [],
      reason: 'Codex CLI does not expose a model list command; enter a model id manually.',
    };
  }
  const detail = sanitizeCliErrorText(result.stderr, 300, redaction);
  throw new ExternalCliModelListError(
    'runner_models_failed',
    detail.length > 0 ? `codex debug models failed: ${detail}` : 'codex debug models failed.',
  );
}

function parseCodexModelsResult(
  stdout: string,
  redaction: CliTextRedaction,
): ExternalCliModelListResult {
  try {
    return { supported: true, models: parseCodexModels(stdout) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ExternalCliModelListError(
      'runner_models_failed',
      sanitizeCliErrorText(message, 300, redaction),
    );
  }
}

export async function listCodexModels(
  input: ExternalCliListModelsInput,
  environment?: ExternalCliEnvironment,
): Promise<ExternalCliModelListResult> {
  if ((environment === undefined ? Bun.which('codex') : environment.binaryPath) === null) {
    throw new ExternalCliModelListError(
      'runner_unavailable',
      'Codex CLI is not installed or not on PATH.',
    );
  }
  const prepared = prepareCodexModelList(input, environment);
  const argv = ['codex', 'debug', 'models', '--bundled'];
  if (environment?.binaryPath !== undefined && environment.binaryPath !== null) {
    argv[0] = environment.binaryPath;
  }
  let result: Awaited<ReturnType<typeof runBoundedCliCommand>>;
  try {
    result = await runBoundedCliCommand({
      argv,
      cwd: prepared.cwd,
      env: prepared.env,
      timeoutMs: EVAL_CLI_MODELS_TIMEOUT_MS,
      maxStdoutBytes: EVAL_CLI_MODELS_MAX_BYTES,
      maxStderrBytes: EVAL_CLI_STDERR_MAX_BYTES,
    });
  } catch (error) {
    if (isEnoentError(error)) {
      throw new ExternalCliModelListError(
        'runner_unavailable',
        'Codex CLI is not installed or not on PATH.',
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new ExternalCliModelListError(
      'runner_models_failed',
      sanitizeCliErrorText(message, 300, prepared.redaction),
    );
  }
  if (result.timedOut) {
    throw new ExternalCliModelListError('runner_models_timeout', 'Codex model catalog timed out.');
  }
  if (result.exit.code !== 0 || result.exit.signal !== null) {
    return handleCodexModelsFailure(result, prepared.redaction);
  }
  return parseCodexModelsResult(result.stdout, prepared.redaction);
}
