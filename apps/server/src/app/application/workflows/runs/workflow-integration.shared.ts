import type { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { WorkflowVaultSecretMissingError } from '../../../domain/workflow/definition/workflow-vault-refs.ts';
import type {
  WorkflowHttpExecutorPort,
  WorkflowToolExecutorPort,
} from '../../../domain/workflow/run/workflow-integration.port.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export const DEFAULT_INTEGRATION_TIMEOUT_MS = 30_000;

export interface IntegrationHandlerDeps {
  http: WorkflowHttpExecutorPort;
  tools: WorkflowToolExecutorPort;
  secrets: SecretStorePort;
}

export function missingVaultOutcome(
  ctx: AttemptContext,
  nodeId: string,
  error: WorkflowVaultSecretMissingError,
): AttemptOutcome {
  return {
    kind: 'failed',
    error: {
      code: 'vault_secret_missing',
      message: error.message,
      nodeId,
      pathKey: ctx.pathKey,
      details: {
        vaultKey: error.vaultKey,
        envKey: error.envKey,
        field: error.envKey,
        nodeType: error.nodeType,
      },
    },
    failureKind: 'failed',
  };
}

export function setHeader(headers: Record<string, string>, name: string, value: string): void {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      delete headers[key];
    }
  }
  headers[name] = value;
}

export function authHeaderOf(auth: unknown, headers: Record<string, string>): void {
  if (typeof auth === 'string') {
    setHeader(headers, 'Authorization', `Bearer ${auth}`);
    return;
  }
  if (auth === null || typeof auth !== 'object' || Array.isArray(auth)) {
    return;
  }
  const record = auth as { ref?: unknown; scheme?: unknown; header?: unknown; username?: unknown };
  if (typeof record.ref !== 'string') {
    return;
  }
  if (record.scheme === 'basic') {
    const username = typeof record.username === 'string' ? record.username : '';
    setHeader(
      headers,
      'Authorization',
      `Basic ${Buffer.from(`${username}:${record.ref}`).toString('base64')}`,
    );
    return;
  }
  if (record.scheme === 'header') {
    const name = typeof record.header === 'string' ? record.header : 'Authorization';
    setHeader(headers, name, record.ref);
    return;
  }
  setHeader(headers, 'Authorization', `Bearer ${record.ref}`);
}

export function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}

export function stringifyBody(body: unknown): { text: string; json: boolean } {
  if (typeof body === 'string') {
    return { text: body, json: false };
  }
  return { text: JSON.stringify(body ?? null), json: true };
}
