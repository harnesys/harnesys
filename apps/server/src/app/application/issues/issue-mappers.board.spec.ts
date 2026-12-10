import { describe, expect, test } from 'bun:test';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { toBoardPublic } from './issue-mappers.ts';

const ORG_ID = 'org-1';

function board(record: Partial<IssueBoardRecord>): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG_ID,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    departmentId: null,
    archivedAt: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
    statuses: BOARD_TEMPLATES.simple.statuses.map((status) => ({ ...status })),
    rules: [],
    ...record,
  };
}

describe('toBoardPublic run cap fields', () => {
  test('maps the board default and passes the per-status override through', () => {
    const record = board({
      maxRunsPerStatus: 4,
      statuses: BOARD_TEMPLATES.simple.statuses.map((status, index) =>
        index === 1 ? { ...status, maxRunsPerStatus: 2 } : { ...status, maxRunsPerStatus: null },
      ),
    });
    const pub = toBoardPublic(record);
    expect(pub.maxRunsPerStatus).toBe(4);
    expect(pub.statuses.map((status) => status.maxRunsPerStatus)).toEqual([null, 2, null]);
  });

  test('falls back to the default cap of 10', () => {
    const pub = toBoardPublic(board({}));
    expect(pub.maxRunsPerStatus).toBe(10);
  });
});
