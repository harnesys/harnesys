import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { issuesCapability } from './index.ts';

export const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

export const ctx = { runId: 'run-1' } as ToolContext;

export interface Calls {
  methods: Array<{ method: string; args: unknown[] }>;
}

function record(calls: Calls, method: string, args: unknown[]): void {
  calls.methods.push({ method, args });
}

export function fakeIssues(calls: Calls) {
  const board = {
    id: 'b-1',
    name: 'Board',
    description: '',
    color: '',
    icon: '',
    departmentId: null,
    status: 'active',
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    statuses: [
      { key: 'doing', label: 'Doing', category: 'started', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [],
    maxRunsPerStatus: 10,
    maxConcurrentRuns: null,
  };
  const label = (title: string) => ({
    id: `label-${title}`,
    title,
    color: '#808080',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  return {
    listBoards: async (...args: unknown[]) => {
      record(calls, 'listBoards', args);
      return [board];
    },
    listSources: async (...args: unknown[]) => {
      record(calls, 'listSources', args);
      return [];
    },
    createBoard: async (...args: unknown[]) => {
      record(calls, 'createBoard', args);
      return board;
    },
    addBoardStatus: async (...args: unknown[]) => {
      record(calls, 'addBoardStatus', args);
      return board;
    },
    saveBoardRule: async (...args: unknown[]) => {
      record(calls, 'saveBoardRule', args);
      return board;
    },
    previewBoardRule: async (...args: unknown[]) => {
      record(calls, 'previewBoardRule', args);
      return {
        assignee: null,
        executionProfileId: null,
        ruleId: null,
        targetStatusKey: 'done',
        finalStatusKey: 'done',
        addLabelIds: [],
        removeLabelIds: [],
        unassign: false,
        notifications: [],
        stopped: false,
        dispatch: 'none',
        matchedRuleIds: [],
        skippedRules: [],
      };
    },
    list: async (...args: unknown[]) => {
      record(calls, 'list', args);
      return [];
    },
    create: async (...args: unknown[]) => {
      record(calls, 'create', args);
      return {
        id: 'i-1',
        title: 'T',
        statusKey: 'todo',
        sourceName: 'repo',
        sourcePath: '/repo',
      };
    },
    get: async (...args: unknown[]) => {
      record(calls, 'get', args);
      return { issue: { id: 'i-1' }, comments: [] };
    },
    update: async (...args: unknown[]) => {
      record(calls, 'update', args);
      return { id: 'i-1' };
    },
    move: async (...args: unknown[]) => {
      record(calls, 'move', args);
      return { id: 'i-1' };
    },
    assign: async (...args: unknown[]) => {
      record(calls, 'assign', args);
      return { id: 'i-1', assignee: null, dispatch: { kind: 'none' } };
    },
    nudge: async (...args: unknown[]) => {
      record(calls, 'nudge', args);
      return { issue: { id: 'i-1' }, outcome: 'fired', retryAt: null, message: 'ok' };
    },
    redispatch: async (...args: unknown[]) => {
      record(calls, 'redispatch', args);
      return { issue: { id: 'i-1' }, outcome: 'fired', retryAt: null, message: 'ok' };
    },
    archive: async (...args: unknown[]) => {
      record(calls, 'archive', args);
      return { id: 'i-1' };
    },
    comment: async (...args: unknown[]) => {
      record(calls, 'comment', args);
      return { id: 'c-1', body: 'hi' };
    },
    recordVerdict: async (...args: unknown[]) => {
      record(calls, 'recordVerdict', args);
      return { issueId: 'i-1', verdict: 'approved' };
    },
    addDependency: async (...args: unknown[]) => {
      record(calls, 'addDependency', args);
      return { ok: true };
    },
    removeDependency: async (...args: unknown[]) => {
      record(calls, 'removeDependency', args);
      return { ok: true };
    },
    addSourceAttachment: async (...args: unknown[]) => {
      record(calls, 'addSourceAttachment', args);
      return { id: 'att-1' };
    },
    previewEscalation: async (...args: unknown[]) => {
      record(calls, 'previewEscalation', args);
      return { fired: false, targets: [] };
    },
    fireEscalation: async (...args: unknown[]) => {
      record(calls, 'fireEscalation', args);
      return { fired: true, preview: { targets: [] } };
    },
    listLabels: async (...args: unknown[]) => {
      record(calls, 'listLabels', args);
      return [label('dev')];
    },
    createLabel: async (...args: unknown[]) => {
      record(calls, 'createLabel', args);
      const input = args[1] as { title: string };
      return label(input.title);
    },
    deleteLabel: async (...args: unknown[]) => {
      record(calls, 'deleteLabel', args);
    },
  };
}

export function toolsOf(calls: Calls = { methods: [] }): Map<string, ToolDefinition> {
  const issues = fakeIssues(calls) as never;
  const created = issuesCapability.create({
    ports: { issues, watchdog: {} as never },
    spec: {} as never,
    scope,
  });
  return new Map((created.tools ?? []).map((entry) => [entry.name, entry]));
}

export function mustTool(tools: Map<string, ToolDefinition>, name: string): ToolDefinition {
  const found = tools.get(name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}
