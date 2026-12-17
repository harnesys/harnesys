import { mkdirSync, readFileSync } from 'node:fs';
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
  type ExternalCliListModelsInput,
  ExternalCliModelListError,
  type ExternalCliModelListResult,
} from '../external-cli-driver.ts';
import {
  copyUserAuthFile,
  EVAL_CLI_STDERR_MAX_BYTES,
  isEnoentError,
  isRegularFile,
} from '../isolated-cli-home.ts';
import {
  emptyOpencodeCatalogMetadata,
  humanizeOpencodeModelLabel,
  type OpencodeCatalogMetadata,
} from './opencode-catalog.ts';
import {
  buildOpencodeEnv,
  copyOpencodeConfigFiles,
  mergeRedactionSecrets,
  opencodeAuthPath,
  seedOpencodeCredentials,
} from './opencode-isolation.ts';

export {
  buildOpencodeEnv,
  copyOpencodeConfigFiles,
  opencodeAuthPath,
} from './opencode-isolation.ts';

interface ParsedOpencodeLine {
  base: string;
  provider?: string;
  model?: string;
  variant?: string;
}

function parseOpencodeLine(raw: string): ParsedOpencodeLine | null {
  const line = raw.trim();
  if (line.length === 0) {
    return null;
  }
  const hashIndex = line.indexOf('#');
  const base = (hashIndex === -1 ? line : line.slice(0, hashIndex)).trim();
  if (base.length === 0) {
    return null;
  }
  const slash = base.indexOf('/');
  const provider = slash > 0 ? base.slice(0, slash) : undefined;
  const model = slash > 0 && slash < base.length - 1 ? base.slice(slash + 1) : undefined;
  const rawVariant = hashIndex === -1 ? undefined : line.slice(hashIndex + 1);
  const variant = rawVariant !== undefined && rawVariant.length > 0 ? rawVariant : undefined;
  return {
    base,
    ...(provider === undefined ? {} : { provider }),
    ...(model === undefined ? {} : { model }),
    ...(variant === undefined ? {} : { variant }),
  };
}

export function parseOpencodeModels(
  output: string,
  metadata: OpencodeCatalogMetadata = emptyOpencodeCatalogMetadata(),
): EvalRunnerModelInfo[] {
  const grouped = new Map<string, { provider?: string; model?: string; variants: string[] }>();
  for (const raw of output.split(/\r?\n/)) {
    const parsed = parseOpencodeLine(raw);
    if (parsed === null) {
      continue;
    }
    let entry = grouped.get(parsed.base);
    if (entry === undefined) {
      entry = {
        ...(parsed.provider === undefined ? {} : { provider: parsed.provider }),
        ...(parsed.model === undefined ? {} : { model: parsed.model }),
        variants: [],
      };
      grouped.set(parsed.base, entry);
    }
    if (parsed.variant !== undefined && !entry.variants.includes(parsed.variant)) {
      entry.variants.push(parsed.variant);
    }
  }
  return [...grouped.entries()].map(([id, entry]) => {
    const providerLabel =
      entry.provider === undefined ? undefined : metadata.providerLabels.get(entry.provider);
    const efforts = metadata.modelEfforts.get(id);
    return {
      id,
      label: metadata.modelLabels.get(id) ?? humanizeOpencodeModelLabel(id),
      ...(entry.provider === undefined ? {} : { provider: entry.provider }),
      ...(entry.model === undefined ? {} : { model: entry.model }),
      ...(providerLabel === undefined ? {} : { providerLabel }),
      ...(efforts === undefined || efforts.length === 0 ? {} : { efforts: [...efforts] }),
      ...(entry.variants.length === 0 ? {} : { variants: entry.variants }),
    };
  });
}

interface PreparedOpencodeModelList {
  env: Record<string, string>;
  cwd: string;
  metadata: OpencodeCatalogMetadata;
  redaction: CliTextRedaction;
}

function prepareOpencodeModelList(input: ExternalCliListModelsInput): PreparedOpencodeModelList {
  const configDir = join(input.paneHome, '.config', 'opencode');
  const dataHome = join(input.paneHome, '.local', 'share');
  const dataDir = join(dataHome, 'opencode');
  const cacheDir = join(input.paneHome, '.cache');
  const stateDir = join(input.paneHome, '.local', 'state');
  const tmpDir = join(input.paneDir, 'tmp');
  let redaction: CliTextRedaction = {
    panePaths: [input.paneDir, input.paneHome],
  };
  let metadata: OpencodeCatalogMetadata = emptyOpencodeCatalogMetadata();
  let env: Record<string, string>;
  try {
    for (const dir of [configDir, dataDir, cacheDir, stateDir, tmpDir]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const authSource = opencodeAuthPath();
    if (!isRegularFile(authSource)) {
      throw new ExternalCliModelListError('runner_auth_required', 'OpenCode auth is missing.');
    }
    const authDest = join(dataDir, 'auth.json');
    copyUserAuthFile(authSource, authDest);
    const configCopy = copyOpencodeConfigFiles(configDir, cacheDir);
    metadata = configCopy.metadata;
    try {
      redaction = mergeRedactionSecrets(redaction, [
        ...collectAuthSecretValues(readFileSync(authDest, 'utf8')),
        ...configCopy.secretValues,
      ]);
    } catch {}
    env = buildOpencodeEnv(
      input.paneHome,
      {
        OPENCODE_CONFIG_DIR: configDir,
        XDG_DATA_HOME: dataHome,
        XDG_CACHE_HOME: cacheDir,
        XDG_STATE_HOME: stateDir,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        ...configCopy.configEnv,
      },
      configCopy.allowedEnvKeys,
    );
    const credentialSecrets = seedOpencodeCredentials({
      paneDir: input.paneDir,
      paneHome: input.paneHome,
      env,
    });
    redaction = mergeRedactionSecrets(redaction, credentialSecrets);
  } catch (error) {
    if (error instanceof ExternalCliModelListError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    const reason = isEnoentError(error) ? 'runner_auth_required' : 'runner_models_failed';
    throw new ExternalCliModelListError(reason, sanitizeCliErrorText(message, 300, redaction));
  }
  return { env, cwd: input.paneDir, metadata, redaction };
}

function modelsFailure(
  result: { exit: { code: number | null; signal: string | null }; stderr: string },
  redaction: CliTextRedaction,
): ExternalCliModelListError {
  const detail = sanitizeCliErrorText(result.stderr, 300, redaction);
  return new ExternalCliModelListError(
    'runner_models_failed',
    detail.length > 0 ? `opencode models failed: ${detail}` : 'opencode models failed.',
  );
}

export async function listOpencodeModels(
  input: ExternalCliListModelsInput,
): Promise<ExternalCliModelListResult> {
  if (Bun.which('opencode') === null) {
    throw new ExternalCliModelListError(
      'runner_unavailable',
      'OpenCode CLI is not installed or not on PATH.',
    );
  }
  const prepared = prepareOpencodeModelList(input);
  let result: Awaited<ReturnType<typeof runBoundedCliCommand>>;
  try {
    result = await runBoundedCliCommand({
      argv: ['opencode', 'models', '--standalone'],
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
        'OpenCode CLI is not installed or not on PATH.',
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new ExternalCliModelListError(
      'runner_models_failed',
      sanitizeCliErrorText(message, 300, prepared.redaction),
    );
  }
  if (result.timedOut) {
    throw new ExternalCliModelListError(
      'runner_models_timeout',
      'OpenCode model listing timed out.',
    );
  }
  if (result.exit.code !== 0 || result.exit.signal !== null) {
    throw modelsFailure(result, prepared.redaction);
  }
  return { supported: true, models: parseOpencodeModels(result.stdout, prepared.metadata) };
}
