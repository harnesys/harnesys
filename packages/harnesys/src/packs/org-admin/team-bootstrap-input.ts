import { type TeamBootstrapToolBody, TeamBootstrapToolBodySchema } from '@harnesys/contracts';
import type { JsonSchema } from '../../domain/json-schema.ts';

const REFERENCE = 'load_skill org-admin (references/team-bootstrap.md)';

const UNIT_REF_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['kind'],
  properties: {
    kind: { type: 'string', enum: ['new', 'existing'] },
    key: { type: 'string' },
    departmentId: { type: 'string' },
  },
};

const AGENT_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'key plus presetId or name/role/instructions; unit ref {kind:"new",key} or {kind:"existing",departmentId}. Optional: ownerActorId, unit, unitRole, isPrimary, budgetUsdDaily, sharedSourceIds, sourceLevels, skills, mcpServers, tools, budget, graph, permissions, color. See ' +
    REFERENCE +
    '.',
  required: ['key'],
  properties: {
    key: { type: 'string', description: 'Unique key.' },
    presetId: { type: 'string', description: 'Preset id owner/slug.' },
    name: { type: 'string' },
    role: { type: 'string' },
    instructions: { type: 'string' },
    ownerActorId: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
      description: 'Person actor id or null.',
    },
    unit: UNIT_REF_SCHEMA,
    unitRole: {
      type: 'string',
      enum: ['lead', 'deputy', 'member'],
      description: 'Default member.',
    },
    isPrimary: { type: 'boolean', description: 'Default true.' },
    budgetUsdDaily: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    tools: { type: 'array', items: { type: 'string' }, description: 'Tools; packs derived.' },
  },
};

const UNIT_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['key', 'name'],
  properties: {
    key: { type: 'string', description: 'Unique key.' },
    name: { type: 'string' },
    kind: { type: 'string', enum: ['division', 'department', 'team', 'squad'] },
    description: { type: 'string' },
    parent: UNIT_REF_SCHEMA,
    leadAgentKey: { type: 'string' },
    leadActorId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  },
};

const BOARD_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['name', 'statuses', 'rules'],
  properties: {
    name: { type: 'string' },
    description: { type: 'string' },
    icon: { type: 'string' },
    color: { type: 'string' },
    unit: UNIT_REF_SCHEMA,
    statuses: {
      type: 'array',
      minItems: 2,
      maxItems: 20,
      description: 'Statuses; exactly one isEntry.',
      items: {
        type: 'object',
        required: ['key', 'label', 'category', 'order', 'isEntry'],
        properties: {
          key: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{1,38}$' },
          label: { type: 'string' },
          category: { type: 'string', enum: ['backlog', 'started', 'finished', 'cancelled'] },
          order: { type: 'integer', minimum: 0 },
          color: { type: 'string' },
          isEntry: { type: 'boolean' },
          maxRunsPerStatus: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
          maxConcurrentRuns: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
        },
      },
    },
    rules: {
      type: 'array',
      maxItems: 50,
      description: `Rules {trigger, conditions, actions, position, enabled}; shapes: ${REFERENCE}.`,
      items: {
        type: 'object',
        required: ['trigger', 'conditions', 'actions', 'position', 'enabled'],
        properties: {
          trigger: { type: 'object' },
          conditions: { type: 'array', items: { type: 'object' } },
          actions: { type: 'array', items: { type: 'object' } },
          position: { type: 'integer', minimum: 0 },
          enabled: { type: 'boolean' },
        },
      },
    },
  },
};

const POLICY_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['key', 'name', 'event', 'unit', 'steps'],
  properties: {
    key: { type: 'string' },
    name: { type: 'string' },
    event: {
      type: 'string',
      enum: [
        'issue.unassigned',
        'issue.stalled',
        'issue.overdue',
        'approval.pending',
        'issue.status_aged',
      ],
    },
    unit: UNIT_REF_SCHEMA,
    enabled: { type: 'boolean', description: 'Default true.' },
    steps: {
      type: 'array',
      minItems: 1,
      maxItems: 10,
      description: `Steps {afterMinutes, target, action}; shapes: ${REFERENCE}.`,
      items: {
        type: 'object',
        required: ['afterMinutes', 'target', 'action'],
        properties: {
          afterMinutes: { type: 'integer' },
          target: { type: 'object' },
          action: { type: 'object' },
        },
      },
    },
  },
};

export const COMPACT_TEAM_BOOTSTRAP_INPUT_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['idempotencyKey', 'name', 'agents', 'board'],
  properties: {
    idempotencyKey: {
      type: 'string',
      minLength: 8,
      maxLength: 128,
      description: 'Replay key (8-128 chars); repeat returns stored result.',
    },
    name: { type: 'string', description: 'Team name.' },
    defaultOwnerActorId: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
      description: 'Default agent owner person actor id.',
    },
    units: {
      type: 'array',
      maxItems: 20,
      items: UNIT_SCHEMA,
      description:
        'Units, parent-first; parent ref {kind:"new",key} or {kind:"existing",departmentId}.',
    },
    agents: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: AGENT_SCHEMA,
      description: 'Agents.',
    },
    board: BOARD_SCHEMA,
    escalationPolicies: {
      type: 'array',
      maxItems: 10,
      items: POLICY_SCHEMA,
      description: 'Unit-scoped only; unit ref {kind,key|departmentId}.',
    },
  },
};

function valueHint(value: unknown): string {
  if (typeof value === 'string') {
    return ` ("${value}")`;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return ` (${String(value)})`;
  }
  return '';
}

function valueAtPath(root: unknown, path: readonly PropertyKey[]): unknown {
  let current: unknown = root;
  for (const key of path) {
    if (current === null || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<PropertyKey, unknown>)[key];
  }
  return current;
}

function fieldHint(path: string): string {
  if (path === 'idempotencyKey') {
    return '; use 8-128 characters; the same key replays the stored result';
  }
  if (path === 'agents') {
    return '; pass 1-20 agents, each with key and either presetId or name, role and instructions';
  }
  if (/^units\.\d+\.(parent|key)/.test(path)) {
    return '; units are created parent-first; parent is { kind: "new", key } or { kind: "existing", departmentId }';
  }
  if (/^units\.\d+\.leadActorId$/.test(path)) {
    return '; resolve an active person actor id with org_directory, or omit it';
  }
  if (/^agents\.\d+\.(name|role|instructions)$/.test(path)) {
    return '; pass presetId or all three name, role and instructions';
  }
  if (/^agents\.\d+\.unit(\.|$)/.test(path)) {
    return '; unit is { kind: "new", key } referencing units[].key or { kind: "existing", departmentId } from org_directory';
  }
  if (/^agents\.\d+\.ownerActorId$/.test(path)) {
    return '; resolve an active person actor id with org_directory';
  }
  if (/^agents\.\d+\.(sharedSourceIds|sourceLevels)/.test(path)) {
    return '; resolve source ids with source_list';
  }
  if (/^agents\.\d+\.tools$/.test(path)) {
    return '; pass tool names; packs are derived from them';
  }
  if (/^board\.statuses/.test(path)) {
    return '; each status needs key, label, category, order and isEntry; exactly one isEntry; keys match ^[a-z0-9][a-z0-9_-]{1,38}$';
  }
  if (/^board\.rules/.test(path)) {
    return `; rule = { trigger, conditions[], actions[] (1+), position, enabled }; shapes in ${REFERENCE}`;
  }
  if (/^escalationPolicies\.\d+\.steps/.test(path)) {
    return `; step = { afterMinutes, target, action }; shapes in ${REFERENCE}`;
  }
  if (/^escalationPolicies\.\d+\.unit/.test(path)) {
    return '; policies are unit-scoped: unit is { kind: "new", key } or { kind: "existing", departmentId }';
  }
  return '';
}

export function formatTeamBootstrapError(
  raw: unknown,
  error: {
    issues: readonly { path: readonly PropertyKey[]; message: string }[];
  },
): string {
  const parts = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : 'input';
    const value = valueAtPath(raw, issue.path);
    return `${path}${valueHint(value)}: ${issue.message}${fieldHint(path)}`;
  });
  return `invalid org_team_bootstrap input — ${parts.join('; ')}. Field shapes and limits: ${REFERENCE}`;
}

export function parseTeamBootstrapInput(
  raw: unknown,
): { ok: true; body: TeamBootstrapToolBody } | { ok: false; error: string } {
  const parsed = TeamBootstrapToolBodySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return { ok: false, error: formatTeamBootstrapError(raw ?? {}, parsed.error) };
  }
  return { ok: true, body: parsed.data };
}
