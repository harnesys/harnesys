import type { SecretStorePort } from '../../secret/secret-store.port.ts';
import { vaultStorageKey } from '../../secret/vault-keys.ts';
import {
  parseWorkflowVaultRefs,
  vaultKind,
  type WorkflowVaultNodeType,
  type WorkflowVaultRefMatch,
  WorkflowVaultSecretMissingError,
  type WorkflowVaultSecretValue,
} from './workflow-vault-refs.ts';

export type { WorkflowVaultSecretValue } from './workflow-vault-refs.ts';

export interface WorkflowVaultResolver {
  resolveValue(value: unknown, fieldKey: string): Promise<unknown>;
  secretValues: WorkflowVaultSecretValue[];
}

export function createWorkflowVaultResolver(input: {
  orgId: string;
  nodeId: string;
  nodeType?: WorkflowVaultNodeType;
  secrets: SecretStorePort;
}): WorkflowVaultResolver {
  const nodeType = input.nodeType ?? 'script';
  const cache = new Map<string, string>();
  const secretValues: WorkflowVaultSecretValue[] = [];
  const seenSecretValues = new Set<string>();

  async function resolveString(value: string, fieldKey: string): Promise<string> {
    const refs = parseWorkflowVaultRefs(value);
    if (refs.length === 0) {
      return value;
    }
    return await resolveEnvValue({
      orgId: input.orgId,
      nodeId: input.nodeId,
      nodeType,
      envKey: fieldKey,
      value,
      refs,
      secrets: input.secrets,
      cache,
      secretValues,
      seenSecretValues,
    });
  }

  async function resolveDeep(value: unknown, fieldKey: string): Promise<unknown> {
    if (typeof value === 'string') {
      return await resolveString(value, fieldKey);
    }
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      for (const entry of value) {
        out.push(await resolveDeep(entry, fieldKey));
      }
      return out;
    }
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        out[key] = await resolveDeep(entry, fieldKey);
      }
      return out;
    }
    return value;
  }

  return {
    resolveValue: async (value, fieldKey) => await resolveDeep(value, fieldKey),
    secretValues,
  };
}

export async function resolveWorkflowVaultFields(input: {
  orgId: string;
  nodeId: string;
  nodeType: WorkflowVaultNodeType;
  fields: Record<string, unknown>;
  secrets: SecretStorePort;
}): Promise<{ fields: Record<string, unknown>; secretValues: WorkflowVaultSecretValue[] }> {
  const resolver = createWorkflowVaultResolver({
    orgId: input.orgId,
    nodeId: input.nodeId,
    nodeType: input.nodeType,
    secrets: input.secrets,
  });
  const fields: Record<string, unknown> = {};
  for (const [fieldKey, value] of Object.entries(input.fields)) {
    fields[fieldKey] = await resolver.resolveValue(value, fieldKey);
  }
  return { fields, secretValues: resolver.secretValues };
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
      nodeType: 'script',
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
  nodeType: WorkflowVaultNodeType;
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
    nodeType?: WorkflowVaultNodeType;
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
      ...(ctx.nodeType === undefined ? {} : { nodeType: ctx.nodeType }),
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
