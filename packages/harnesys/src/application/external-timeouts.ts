export const MCP_CONNECT_TIMEOUT_MS = 30_000;
export const MCP_LIST_TOOLS_TIMEOUT_MS = 30_000;
export const MCP_CALL_TOOL_TIMEOUT_MS = 120_000;
export const MCP_RESOURCE_TIMEOUT_MS = 120_000;
export const EMBEDDINGS_TIMEOUT_MS = 60_000;
export const DECISION_TIMEOUT_MS = 60_000;
export const MEDIA_TIMEOUT_MS = 120_000;

export interface ExternalTimeoutsConfig {
  mcpConnectMs: number;
  mcpListToolsMs: number;
  mcpCallToolMs: number;
  mcpResourceMs: number;
  embeddingsMs: number;
  decisionMs: number;
  mediaMs: number;
}

export const DEFAULT_EXTERNAL_TIMEOUTS: Readonly<ExternalTimeoutsConfig> = Object.freeze({
  mcpConnectMs: MCP_CONNECT_TIMEOUT_MS,
  mcpListToolsMs: MCP_LIST_TOOLS_TIMEOUT_MS,
  mcpCallToolMs: MCP_CALL_TOOL_TIMEOUT_MS,
  mcpResourceMs: MCP_RESOURCE_TIMEOUT_MS,
  embeddingsMs: EMBEDDINGS_TIMEOUT_MS,
  decisionMs: DECISION_TIMEOUT_MS,
  mediaMs: MEDIA_TIMEOUT_MS,
});

const ENV_TIMEOUT_KEYS: Readonly<Record<keyof ExternalTimeoutsConfig, string>> = {
  mcpConnectMs: 'HARNESYS_TIMEOUT_MCP_CONNECT_MS',
  mcpListToolsMs: 'HARNESYS_TIMEOUT_MCP_LIST_TOOLS_MS',
  mcpCallToolMs: 'HARNESYS_TIMEOUT_MCP_CALL_TOOL_MS',
  mcpResourceMs: 'HARNESYS_TIMEOUT_MCP_RESOURCE_MS',
  embeddingsMs: 'HARNESYS_TIMEOUT_EMBEDDINGS_MS',
  decisionMs: 'HARNESYS_TIMEOUT_DECISION_MS',
  mediaMs: 'HARNESYS_TIMEOUT_MEDIA_MS',
};

let runtimeOverrides: Partial<ExternalTimeoutsConfig> = {};

function parsePositiveMs(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function validTimeout(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

export function configureExternalTimeouts(overrides: Partial<ExternalTimeoutsConfig>): void {
  runtimeOverrides = { ...runtimeOverrides, ...overrides };
}

export function resetExternalTimeouts(): void {
  runtimeOverrides = {};
}

export function getExternalTimeouts(): Readonly<ExternalTimeoutsConfig> {
  return {
    mcpConnectMs: resolveTimeout('mcpConnectMs'),
    mcpListToolsMs: resolveTimeout('mcpListToolsMs'),
    mcpCallToolMs: resolveTimeout('mcpCallToolMs'),
    mcpResourceMs: resolveTimeout('mcpResourceMs'),
    embeddingsMs: resolveTimeout('embeddingsMs'),
    decisionMs: resolveTimeout('decisionMs'),
    mediaMs: resolveTimeout('mediaMs'),
  };
}

function resolveTimeout(key: keyof ExternalTimeoutsConfig): number {
  const fromRuntime = runtimeOverrides[key];
  if (fromRuntime !== undefined) {
    return validTimeout(fromRuntime, DEFAULT_EXTERNAL_TIMEOUTS[key]);
  }
  const fromEnv = parsePositiveMs(process.env[ENV_TIMEOUT_KEYS[key]]);
  return validTimeout(fromEnv, DEFAULT_EXTERNAL_TIMEOUTS[key]);
}

export function composeTimeoutSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(Math.max(1, Math.floor(timeoutMs)));
  return signal === undefined ? timeoutSignal : AbortSignal.any([signal, timeoutSignal]);
}
