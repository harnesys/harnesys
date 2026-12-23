import type {
  HttpNode,
  ScriptNode,
  ToolNode,
  VaultEntryKind,
  WorkflowPreflightWarning,
  WorkflowSpec,
} from '@harnesys/contracts';
import type { SecretStorePort } from '../../secret/secret-store.port.ts';
import { isValidVaultName, vaultStorageKey } from '../../secret/vault-keys.ts';
import { collectWorkflowNodes } from './workflow-spec-graph.ts';

export type WorkflowVaultRefKind = 'secret' | 'var';
export type WorkflowVaultNodeType = 'script' | 'http' | 'tool';

export interface WorkflowScriptVaultEnvRef {
  nodeId: string;
  envKey: string;
  kind: WorkflowVaultRefKind;
  name: string;
  nodeType?: WorkflowVaultNodeType;
}

export interface WorkflowVaultRefUsage {
  nodeId: string;
  nodeType: WorkflowVaultNodeType;
  fieldKey: string;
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

export function vaultKind(kind: WorkflowVaultRefKind): VaultEntryKind {
  return kind === 'secret' ? 'secret' : 'variable';
}

export class WorkflowVaultSecretMissingError extends Error {
  readonly vaultKey: string;
  readonly storageKey: string;
  readonly envKey: string;
  readonly nodeId: string;
  readonly nodeType: WorkflowVaultNodeType;
  readonly kind: WorkflowVaultRefKind;
  readonly vaultName: string;

  constructor(input: {
    nodeId: string;
    envKey: string;
    kind: WorkflowVaultRefKind;
    name: string;
    nodeType?: WorkflowVaultNodeType;
  }) {
    const storageKey = vaultStorageKey(vaultKind(input.kind), input.name);
    const nodeType = input.nodeType ?? 'script';
    super(vaultMissingMessage(input.nodeId, input.envKey, storageKey, nodeType));
    this.name = 'WorkflowVaultSecretMissingError';
    this.vaultKey = storageKey;
    this.storageKey = storageKey;
    this.envKey = input.envKey;
    this.nodeId = input.nodeId;
    this.nodeType = nodeType;
    this.kind = input.kind;
    this.vaultName = input.name;
  }
}

function vaultMissingMessage(
  nodeId: string,
  envKey: string,
  storageKey: string,
  nodeType: WorkflowVaultNodeType = 'script',
): string {
  const where =
    nodeType === 'script'
      ? `script "${nodeId}" env "${envKey}"`
      : `${nodeType} "${nodeId}" field "${envKey}"`;
  return `vault key "${storageKey}" not found for ${where} — set it in the vault or fix the reference`;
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

function collectStringRefs(value: unknown, visit: (text: string) => void): void {
  if (typeof value === 'string') {
    visit(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectStringRefs(entry, visit);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectStringRefs(entry, visit);
    }
  }
}

function collectHttpVaultRefs(
  nodeId: string,
  node: HttpNode,
  refs: WorkflowVaultRefUsage[],
  seen: Set<string>,
): void {
  const add = (fieldKey: string, text: string): void => {
    for (const ref of parseWorkflowVaultRefs(text)) {
      const key = `${nodeId}\0${fieldKey}\0${ref.kind}\0${ref.name}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      refs.push({ nodeId, nodeType: 'http', fieldKey, kind: ref.kind, name: ref.name });
    }
  };
  if (node.auth !== undefined) {
    const authRef = typeof node.auth === 'string' ? node.auth : node.auth.ref;
    add('auth', authRef);
  }
  add('url', node.url);
  if (node.headers !== undefined) {
    for (const [key, value] of Object.entries(node.headers)) {
      add(`headers.${key}`, value);
    }
  }
  if (node.query !== undefined) {
    for (const [key, value] of Object.entries(node.query)) {
      if (typeof value === 'string') {
        add(`query.${key}`, value);
      }
    }
  }
  if (node.body !== undefined) {
    collectStringRefs(node.body, (text) => add('body', text));
  }
}

function addVaultRefUsage(
  refs: WorkflowVaultRefUsage[],
  seen: Set<string>,
  input: {
    nodeId: string;
    nodeType: WorkflowVaultNodeType;
    fieldKey: string;
    kind: WorkflowVaultRefKind;
    name: string;
  },
): void {
  const key = `${input.nodeId}\0${input.fieldKey}\0${input.kind}\0${input.name}`;
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  refs.push(input);
}

function collectEnvVaultRefs(
  node: ScriptNode,
  refs: WorkflowVaultRefUsage[],
  seen: Set<string>,
): void {
  if (node.env === undefined) {
    return;
  }
  for (const [envKey, value] of Object.entries(node.env)) {
    for (const ref of parseWorkflowVaultRefs(value)) {
      addVaultRefUsage(refs, seen, {
        nodeId: node.id,
        nodeType: 'script',
        fieldKey: envKey,
        kind: ref.kind,
        name: ref.name,
      });
    }
  }
}

function collectToolVaultRefs(
  node: ToolNode,
  refs: WorkflowVaultRefUsage[],
  seen: Set<string>,
): void {
  collectStringRefs(node.input, (text) => {
    for (const ref of parseWorkflowVaultRefs(text)) {
      addVaultRefUsage(refs, seen, {
        nodeId: node.id,
        nodeType: 'tool',
        fieldKey: 'input',
        kind: ref.kind,
        name: ref.name,
      });
    }
  });
}

export function collectWorkflowVaultRefs(spec: WorkflowSpec): WorkflowVaultRefUsage[] {
  const refs: WorkflowVaultRefUsage[] = [];
  const seen = new Set<string>();
  for (const node of collectWorkflowNodes(spec.graph)) {
    if (node.type === 'script') {
      collectEnvVaultRefs(node, refs, seen);
    } else if (node.type === 'http') {
      collectHttpVaultRefs(node.id, node, refs, seen);
    } else if (node.type === 'tool') {
      collectToolVaultRefs(node, refs, seen);
    }
  }
  return refs;
}

export function collectWorkflowScriptVaultEnvRefs(spec: WorkflowSpec): WorkflowScriptVaultEnvRef[] {
  return collectWorkflowVaultRefs(spec)
    .filter((ref) => ref.nodeType === 'script')
    .map((ref) => ({
      nodeId: ref.nodeId,
      envKey: ref.fieldKey,
      kind: ref.kind,
      name: ref.name,
      nodeType: 'script',
    }));
}

export async function workflowVaultPreflightWarnings(
  orgId: string,
  spec: WorkflowSpec,
  secrets: SecretStorePort,
): Promise<WorkflowPreflightWarning[]> {
  const warnings: WorkflowPreflightWarning[] = [];
  for (const ref of collectWorkflowVaultRefs(spec)) {
    const storageKey = vaultStorageKey(vaultKind(ref.kind), ref.name);
    const value = await secrets.get(orgId, storageKey);
    if (value !== null && value !== '') {
      continue;
    }
    warnings.push({
      code: 'vault_secret_missing',
      message: vaultMissingMessage(ref.nodeId, ref.fieldKey, storageKey, ref.nodeType),
      severity: 'error',
      nodeId: ref.nodeId,
    });
  }
  return warnings;
}
