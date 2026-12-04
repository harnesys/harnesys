import type { AgentPresetBody, TeamBootstrapBody } from '@harnesys/contracts';
import { TeamBootstrapBodySchema } from '@harnesys/contracts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';

export const ORG_ID = crypto.randomUUID();
export const OWNER_ACTOR_ID = '11111111-1111-4111-8111-111111111111';
export const SOURCE_ID = 'source-1';

export const PRESET: AgentPresetBody = {
  name: 'Preset Lead',
  role: 'lead',
  instructions: 'Preset instructions',
  color: 'blue',
  skills: ['planning'],
  tools: ['read_file'],
  mcpServers: ['fs'],
  budget: { maxSteps: 12 },
  capabilities: { issues: {} },
  permissions: { 'fs.write': 'ask' },
  graph: {
    nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
    edges: [{ from: 'start', to: 'end' }],
  },
};

export const BOOTSTRAP_BODY: TeamBootstrapBody = TeamBootstrapBodySchema.parse({
  idempotencyKey: 'bootstrap-key',
  name: 'Alpha',
  defaultOwnerActorId: OWNER_ACTOR_ID,
  units: [
    { key: 'platform', name: 'Platform' },
    {
      key: 'crawler',
      name: 'Crawler',
      parent: { kind: 'new', key: 'platform' },
      leadAgentKey: 'lead',
    },
  ],
  agents: [
    {
      key: 'lead',
      presetId: 'local/lead',
      name: 'Lead',
      modelId: 'model-1',
      unit: { kind: 'new', key: 'platform' },
      unitRole: 'lead',
      tools: ['read_file', 'write_file'],
    },
    {
      key: 'crawler',
      name: 'Crawler',
      role: 'worker',
      instructions: 'Crawl sources',
      modelId: 'model-2',
      unit: { kind: 'new', key: 'crawler' },
      sharedSourceIds: [SOURCE_ID],
      sourceLevels: { [SOURCE_ID]: 'edit' },
      tools: ['write_file'],
      color: 'green',
    },
  ],
  board: {
    name: 'Crawler board',
    unit: { kind: 'new', key: 'crawler' },
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [
      {
        trigger: { type: 'status_entered', statusKey: 'todo' },
        conditions: [],
        actions: [{ type: 'assign_role', roleKey: 'crawler' }],
        position: 0,
        enabled: true,
      },
    ],
  },
  escalationPolicies: [
    {
      key: 'unassigned',
      name: 'Unassigned',
      event: 'issue.unassigned',
      unit: { kind: 'new', key: 'crawler' },
      steps: [
        {
          afterMinutes: 0,
          target: { kind: 'subject-lead' },
          action: { kind: 'notify' },
        },
      ],
    },
  ],
});

export const SOURCE: SourceRecord = {
  id: SOURCE_ID,
  orgId: ORG_ID,
  name: 'Source',
  description: null,
  distribution: { kind: 'host-bound', hostId: '22222222-2222-4222-8222-222222222222' },
  uiVisibility: 'org',
  managed: false,
  vcs: null,
  availability: { hostIds: [] },
  lspJson: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
