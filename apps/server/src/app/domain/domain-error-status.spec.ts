import { describe, expect, test } from 'bun:test';
import { mapToErrorResponse } from '@harnesys/brix';
import { BoardImportValidationException } from './issue/board.error.ts';
import { IssueHandoffBlockedException } from './issue/issue.error.ts';
import { IssueExportValidationException } from './issue/issue-export.error.ts';
import {
  SourceAccountNotFoundException,
  SourceAccountUnavailableException,
  WorktreeNotCleanException,
  WorktreeSourceNotReadyException,
} from './source/source.error.ts';
import { RunHostUnknownException } from './source/source-path.error.ts';
import { CompactionNotConfiguredException } from './thread/thread.error.ts';

describe('domain errors avoid accidental 500 statuses', () => {
  const cases = [
    [new BoardImportValidationException('bad board'), 400, 'BOARD_IMPORT_VALIDATION'],
    [new IssueExportValidationException('bad export'), 400, 'ISSUE_EXPORT_VALIDATION'],
    [new IssueHandoffBlockedException('i-1', 'no target'), 422, 'ISSUE_HANDOFF_BLOCKED'],
    [new SourceAccountNotFoundException('o-1', 'a-1'), 404, 'SOURCE_ACCOUNT_NOT_FOUND'],
    [
      new SourceAccountUnavailableException('o-1', 'a-1', 'missing key'),
      409,
      'SOURCE_ACCOUNT_UNAVAILABLE',
    ],
    [new WorktreeNotCleanException('w-1', 'dirty'), 409, 'WORKTREE_NOT_CLEAN'],
    [new WorktreeSourceNotReadyException('s-1', 'h-1'), 409, 'SOURCE_NOT_READY'],
    [new RunHostUnknownException(), 409, 'RUN_HOST_UNKNOWN'],
    [new CompactionNotConfiguredException(), 409, 'compaction_not_configured'],
  ] as const;
  for (const [err, status, code] of cases) {
    test(`${code} maps to ${status}`, () => {
      const body = mapToErrorResponse(err, { path: '/api/test' });
      expect(body.statusCode).toBe(status);
      expect(body.errorCode).toBe(code);
    });
  }
});
