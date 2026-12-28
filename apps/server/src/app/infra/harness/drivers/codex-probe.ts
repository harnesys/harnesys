import type { HarnessEnvironment, HarnessModelInfo, HarnessProbeResult } from '../driver.ts';
import { baseEnv, probeVersionBinary, runSyncCommand, withTimeout } from './probe.ts';
import { isRecord, stringValue } from './protocol.ts';
import { ChildLineProcess } from './shared.ts';

export function probeCodex(environment: HarnessEnvironment): HarnessProbeResult {
  const probe = probeVersionBinary(environment, 'codex');
  if (!probe.result.available || probe.binary === null) {
    return probe.result;
  }
  const env = baseEnv({ PATH: environment.pathEnv });
  const auth = runSyncCommand([probe.binary, 'login', 'status'], env);
  const authText = `${auth.stdout}\n${auth.stderr}`;
  if (auth.exitCode !== 0 || /not logged in/i.test(authText)) {
    return { ...probe.result, available: false, unavailableReason: 'auth_missing' };
  }
  return probe.result;
}

function effortValueOf(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (!isRecord(raw)) {
    return undefined;
  }
  const effort = stringValue(raw.reasoningEffort) ?? stringValue(raw.effort);
  if (effort === undefined) {
    return undefined;
  }
  const trimmed = effort.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function rawEffortLevels(entry: Record<string, unknown>): unknown[] {
  if (Array.isArray(entry.supportedReasoningEfforts)) {
    return entry.supportedReasoningEfforts;
  }
  if (Array.isArray(entry.supported_reasoning_levels)) {
    return entry.supported_reasoning_levels;
  }
  return [];
}

function defaultEffortOf(entry: Record<string, unknown>): string | undefined {
  const raw =
    stringValue(entry.defaultReasoningEffort) ?? stringValue(entry.default_reasoning_level);
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseModelEfforts(entry: Record<string, unknown>): string[] {
  const efforts: string[] = [];
  for (const item of rawEffortLevels(entry)) {
    const effort = effortValueOf(item);
    if (effort !== undefined && !efforts.includes(effort)) {
      efforts.push(effort);
    }
  }
  const defaultEffort = defaultEffortOf(entry);
  if (defaultEffort !== undefined && !efforts.includes(defaultEffort)) {
    efforts.push(defaultEffort);
  }
  return efforts;
}

function parseModelListEntry(entry: Record<string, unknown>): HarnessModelInfo | null {
  const modelId = stringValue(entry.model) ?? stringValue(entry.id);
  if (modelId === undefined || modelId.length === 0) {
    return null;
  }
  const efforts = parseModelEfforts(entry);
  const defaultEffort = defaultEffortOf(entry);
  return {
    id: modelId,
    label: stringValue(entry.displayName) ?? stringValue(entry.display_name) ?? modelId,
    model: modelId,
    ...(efforts.length === 0 ? {} : { efforts }),
    ...(defaultEffort === undefined ? {} : { defaultEffort }),
    ...(entry.isDefault === true || entry.is_default === true ? { default: true } : {}),
  };
}

function parseModelList(frame: Record<string, unknown>): HarnessModelInfo[] {
  const record = isRecord(frame.result) ? frame.result : {};
  const data = Array.isArray(record.data) ? record.data : [];
  const models: HarnessModelInfo[] = [];
  for (const entry of data) {
    if (!isRecord(entry)) {
      continue;
    }
    const model = parseModelListEntry(entry);
    if (model !== null) {
      models.push(model);
    }
  }
  return models;
}

export async function listCodexModels(
  environment: HarnessEnvironment,
): Promise<HarnessModelInfo[]> {
  const env = baseEnv({ PATH: environment.pathEnv });
  const probe = probeVersionBinary(environment, 'codex');
  if (probe.binary === null) {
    return [];
  }
  let resolveList: ((models: HarnessModelInfo[]) => void) | null = null;
  const result = new Promise<HarnessModelInfo[]>((resolve) => {
    resolveList = resolve;
  });
  const initId = 1;
  const listId = 2;
  let child: ChildLineProcess | null = null;
  child = new ChildLineProcess([probe.binary, 'app-server', '--stdio'], {
    cwd: process.cwd(),
    env,
    onLine: (line) => {
      try {
        const frame: unknown = JSON.parse(line);
        if (!isRecord(frame)) {
          return;
        }
        const id = typeof frame.id === 'number' ? frame.id : Number(frame.id);
        if (id === initId) {
          child?.writeLine({ method: 'initialized', params: {} });
          child?.writeLine({ id: listId, method: 'model/list', params: { limit: 100 } });
          return;
        }
        if (id === listId) {
          resolveList?.(parseModelList(frame));
          resolveList = null;
        }
      } catch {}
    },
  });
  child.writeLine({
    id: initId,
    method: 'initialize',
    params: {
      clientInfo: { name: 'harnesys', title: 'Harnesys', version: '0.1.0' },
      capabilities: { experimentalApi: true, mcpServerOpenaiFormElicitation: true },
    },
  });
  try {
    return await withTimeout(result, 10_000, 'Codex model discovery timed out').catch(() => []);
  } finally {
    await child.terminate().catch(() => undefined);
  }
}
