import type { VaultEntryKind, WorkflowPreflightWarning, WorkflowSpec } from '@harnesys/contracts';
import type { SecretStorePort } from '../../secret/secret-store.port.ts';
import { isValidVaultName, vaultStorageKey } from '../../secret/vault-keys.ts';
import { collectWorkflowNodes } from './workflow-spec-graph.ts';

export type WorkflowVaultRefKind = 'secret' | 'var';

export interface WorkflowScriptVaultEnvRef {
  nodeId: string;
  envKey: string;
  kind: WorkflowVaultRefKind;
  name: string;
}

export interface WorkflowVaultRefMatch {
  kind: WorkflowVaultRefKind;
  name: string;
  start: number;
  end: number;
}

export interface WorkflowVaultSecretValue {
  name: string;
  value: string;
}

const WHOLE_REF_PATTERN = /^(secret|var):([A-Za-z][A-Za-z0-9_-]{0,63})$/;
const PLACEHOLDER_PATTERN = /\$\{(secret|var):([^}]+)\}/g;

function vaultKind(kind: WorkflowVaultRefKind): VaultEntryKind {
  return kind === 'secret' ? 'secret' : 'variable';
}

export class WorkflowVaultSecretMissingError extends Error {
  readonly vaultKey: string;
  readonly storageKey: string;
  readonly envKey: string;
  readonly nodeId: string;
  readonly kind: WorkflowVaultRefKind;
  readonly vaultName: string;

  constructor(input: {
    nodeId: string;
    envKey: string;
    kind: WorkflowVaultRefKind;
    name: string;
  }) {
    const storageKey = vaultStorageKey(vaultKind(input.kind), input.name);
    super(vaultMissingMessage(input.nodeId, input.envKey, storageKey));
    this.name = 'WorkflowVaultSecretMissingError';
    this.vaultKey = storageKey;
    this.storageKey = storageKey;
    this.envKey = input.envKey;
    this.nodeId = input.nodeId;
    this.kind = input.kind;
    this.vaultName = input.name;
  }
}

function vaultMissingMessage(nodeId: string, envKey: string, storageKey: string): string {
  return `vault key "${storageKey}" not found for script "${nodeId}" env "${envKey}" — set it in the vault or fix the reference`;
}

export function parseWorkflowVaultRefs(value: string): WorkflowVaultRefMatch[] {
  const whole = WHOLE_REF_PATTERN.exec(value);
  if (whole !== null) {
    const kind = whole[1];
    const name = whole[2];
    if (kind !== undefined && name !== undefined) {
      return [{ kind: kind as WorkflowVaultRefKind, name, start: 0, end: value.length }];
    }
  }
  const refs: WorkflowVaultRefMatch[] = [];
  for (const match of value.matchAll(PLACEHOLDER_PATTERN)) {
    const kind = match[1];
    const rawName = match[2];
    if (kind === undefined || rawName === undefined) {
      continue;
    }
    const name = rawName.trim();
    if (!isValidVaultName(name)) {
      continue;
    }
    const start = match.index ?? 0;
    refs.push({ kind: kind as WorkflowVaultRefKind, name, start, end: start + match[0].length });
  }
  return refs;
}

export function collectWorkflowScriptVaultEnvRefs(spec: WorkflowSpec): WorkflowScriptVaultEnvRef[] {
  const refs: WorkflowScriptVaultEnvRef[] = [];
  const seen = new Set<string>();
  for (const node of collectWorkflowNodes(spec.graph)) {
    if (node.type !== 'script' || node.env === undefined) {
      continue;
    }
    for (const [envKey, value] of Object.entries(node.env)) {
      for (const ref of parseWorkflowVaultRefs(value)) {
        const key = `${node.id}\0${envKey}\0${ref.kind}\0${ref.name}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        refs.push({ nodeId: node.id, envKey, kind: ref.kind, name: ref.name });
      }
    }
  }
  return refs;
}

export async function workflowVaultPreflightWarnings(
  orgId: string,
  spec: WorkflowSpec,
  secrets: SecretStorePort,
): Promise<WorkflowPreflightWarning[]> {
  const warnings: WorkflowPreflightWarning[] = [];
  for (const ref of collectWorkflowScriptVaultEnvRefs(spec)) {
    const storageKey = vaultStorageKey(vaultKind(ref.kind), ref.name);
    const value = await secrets.get(orgId, storageKey);
    if (value !== null && value !== '') {
      continue;
    }
    warnings.push({
      code: 'vault_secret_missing',
      message: vaultMissingMessage(ref.nodeId, ref.envKey, storageKey),
      severity: 'error',
      nodeId: ref.nodeId,
    });
  }
  return warnings;
}

export async function resolveWorkflowScriptVaultEnv(input: {
  orgId: string;
  nodeId: string;
  env: Record<string, string>;
  secrets: SecretStorePort;
}): Promise<{ env: Record<string, string>; secretValues: WorkflowVaultSecretValue[] }> {
  const cache = new Map<string, string>();
  const secretValues: WorkflowVaultSecretValue[] = [];
  const seenSecretValues = new Set<string>();
  const env: Record<string, string> = {};
  for (const [envKey, value] of Object.entries(input.env)) {
    const refs = parseWorkflowVaultRefs(value);
    if (refs.length === 0) {
      env[envKey] = value;
      continue;
    }
    env[envKey] = await resolveEnvValue({
      orgId: input.orgId,
      nodeId: input.nodeId,
      envKey,
      value,
      refs,
      secrets: input.secrets,
      cache,
      secretValues,
      seenSecretValues,
    });
  }
  return { env, secretValues };
}

async function resolveEnvValue(ctx: {
  orgId: string;
  nodeId: string;
  envKey: string;
  value: string;
  refs: WorkflowVaultRefMatch[];
  secrets: SecretStorePort;
  cache: Map<string, string>;
  secretValues: WorkflowVaultSecretValue[];
  seenSecretValues: Set<string>;
}): Promise<string> {
  const parts: string[] = [];
  let cursor = 0;
  for (const ref of ctx.refs) {
    const storageKey = vaultStorageKey(vaultKind(ref.kind), ref.name);
    const stored = await lookupVaultValue(ctx, storageKey, ref);
    if (ref.kind === 'secret' && !ctx.seenSecretValues.has(stored)) {
      ctx.seenSecretValues.add(stored);
      ctx.secretValues.push({ name: ref.name, value: stored });
    }
    parts.push(ctx.value.slice(cursor, ref.start));
    parts.push(stored);
    cursor = ref.end;
  }
  parts.push(ctx.value.slice(cursor));
  return parts.join('');
}

async function lookupVaultValue(
  ctx: {
    orgId: string;
    nodeId: string;
    envKey: string;
    secrets: SecretStorePort;
    cache: Map<string, string>;
  },
  storageKey: string,
  ref: WorkflowVaultRefMatch,
): Promise<string> {
  const cached = ctx.cache.get(storageKey);
  if (cached !== undefined) {
    return cached;
  }
  const stored = await ctx.secrets.get(ctx.orgId, storageKey);
  if (stored === null || stored === '') {
    throw new WorkflowVaultSecretMissingError({
      nodeId: ctx.nodeId,
      envKey: ctx.envKey,
      kind: ref.kind,
      name: ref.name,
    });
  }
  ctx.cache.set(storageKey, stored);
  return stored;
}

function sortedSecretValues(
  secretValues: readonly WorkflowVaultSecretValue[],
): WorkflowVaultSecretValue[] {
  return secretValues
    .filter((entry) => entry.value.length > 0)
    .slice()
    .sort((left, right) => right.value.length - left.value.length);
}

export function redactWorkflowSecretText(
  text: string,
  secretValues: readonly WorkflowVaultSecretValue[],
): string {
  let out = text;
  for (const entry of sortedSecretValues(secretValues)) {
    out = out.split(entry.value).join(`[redacted:${entry.name}]`);
  }
  return out;
}

function redactDeep(value: unknown, sorted: readonly WorkflowVaultSecretValue[]): unknown {
  if (typeof value === 'string') {
    let out = value;
    for (const entry of sorted) {
      out = out.split(entry.value).join(`[redacted:${entry.name}]`);
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redactDeep(entry, sorted));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactDeep(entry, sorted);
    }
    return out;
  }
  return value;
}

export function redactWorkflowSecretValues(
  value: unknown,
  secretValues: readonly WorkflowVaultSecretValue[],
): unknown {
  return redactDeep(value, sortedSecretValues(secretValues));
}

export function redactWorkflowSecretDetails(
  value: Record<string, unknown>,
  secretValues: readonly WorkflowVaultSecretValue[],
): Record<string, unknown> {
  const redacted = redactDeep(value, sortedSecretValues(secretValues));
  return redacted !== null && typeof redacted === 'object' && !Array.isArray(redacted)
    ? (redacted as Record<string, unknown>)
    : {};
}
