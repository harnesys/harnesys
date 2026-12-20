import { describe, expect, test } from 'bun:test';
import { BOARD_TRANSFER_FORMAT, BOARD_TRANSFER_VERSION } from '@harnesys/contracts';
import {
  boardTransferImportBody,
  boardTransferVersion,
  boardTransferWorkflows,
  parseBoardTransferFile,
} from './board-transfer';

const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';
const VERSION_ID = '88888888-8888-4888-8888-888888888888';
const NOW = '2026-12-03T00:00:00.000Z';

function board() {
  return {
    name: 'Board',
    maxRunsPerStatus: 10,
    maxConcurrentRuns: null,
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [],
    references: {
      actors: [],
      agents: [],
      labels: [],
      departments: [],
      executionProfiles: [],
    },
  };
}

function snapshot() {
  return {
    id: WORKFLOW_ID,
    slug: 'audit',
    name: 'Audit',
    tags: [],
    versionId: VERSION_ID,
    versionNumber: 1,
    spec: {
      schemaVersion: 1,
      meta: { name: 'Audit', tags: [] },
      inputs: {},
      outputs: {},
      phases: [],
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'end', type: 'end' },
        ],
        edges: [],
      },
    },
    capabilities: {
      agents: [],
      tools: [],
      usesScripts: false,
      usesIssueOps: false,
      usesNotify: false,
      usesHuman: false,
      usesWorktrees: false,
      usesSubflows: false,
      subflowWorkflowIds: [],
    },
    contentHash: 'hash',
    publishedAt: NOW,
  };
}

describe('board transfer v1/v2 parsing', () => {
  test('reads v1 exports without workflows', () => {
    const document = parseBoardTransferFile(
      JSON.stringify({
        format: BOARD_TRANSFER_FORMAT,
        version: BOARD_TRANSFER_VERSION,
        exportedAt: NOW,
        board: board(),
      }),
    );
    expect(boardTransferVersion(document)).toBe(1);
    expect(boardTransferWorkflows(document)).toEqual([]);
    expect(boardTransferImportBody(document, emptyMapping()).workflows).toBeUndefined();
  });

  test('reads v2 exports with embedded workflow snapshots', () => {
    const document = parseBoardTransferFile(
      JSON.stringify({
        format: BOARD_TRANSFER_FORMAT,
        version: 2,
        exportedAt: NOW,
        board: board(),
        workflows: [snapshot()],
      }),
    );
    expect(boardTransferVersion(document)).toBe(2);
    expect(boardTransferWorkflows(document)).toHaveLength(1);
    const body = boardTransferImportBody(document, emptyMapping(), 'Imported');
    expect(body.name).toBe('Imported');
    expect(body.workflows).toHaveLength(1);
  });

  test('rejects files that are not board exports', () => {
    expect(() => parseBoardTransferFile('{bad')).toThrow('not valid JSON');
    expect(() => parseBoardTransferFile('{"foo":1}')).toThrow('not a Harnesys board export');
  });
});

function emptyMapping() {
  return {
    actors: {},
    agents: {},
    labels: {},
    departments: {},
    executionProfiles: {},
  };
}
