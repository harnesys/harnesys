import { describe, expect, test } from 'bun:test';
import { mapToErrorResponse } from '@harnesys/brix';
import { SftpError } from './host/sftp.port.ts';
import { BoardImportValidationException } from './issue/board.error.ts';
import { IssueHandoffBlockedException } from './issue/issue.error.ts';
import { IssueExportValidationException } from './issue/issue-export.error.ts';
import { ModelProviderException } from './model-execution/model-execution.error.ts';
import {
  SourceAccountNotFoundException,
  SourceAccountUnavailableException,
  WorktreeBranchInUseException,
  WorktreeNotCleanException,
  WorktreeSourceNotReadyException,
} from './source/source.error.ts';
import {
  RunHostUnknownException,
  SourcePathOwnedByOtherOrgException,
} from './source/source-path.error.ts';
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
    [new WorktreeBranchInUseException('main', 'w-1'), 409, 'BRANCH_IN_USE'],
    [new WorktreeSourceNotReadyException('s-1', 'h-1'), 409, 'SOURCE_NOT_READY'],
    [new RunHostUnknownException(), 409, 'RUN_HOST_UNKNOWN'],
    [new CompactionNotConfiguredException(), 409, 'compaction_not_configured'],
    [new SftpError('SFTP_NO_SUCH_FILE', 'missing'), 404, 'SFTP_NO_SUCH_FILE'],
    [new SftpError('SFTP_PERMISSION_DENIED', 'denied'), 403, 'SFTP_PERMISSION_DENIED'],
    [new SftpError('SFTP_CONFLICT', 'exists'), 409, 'SFTP_CONFLICT'],
    [new SftpError('SFTP_EOF', 'eof'), 502, 'SFTP_EOF'],
    [new SftpError('SFTP_FAILURE', 'failed'), 502, 'SFTP_FAILURE'],
  ] as const;
  for (const [err, status, code] of cases) {
    test(`${code} maps to ${status}`, () => {
      const body = mapToErrorResponse(err, { path: '/api/test' });
      expect(body.statusCode).toBe(status);
      expect(body.errorCode).toBe(code);
    });
  }

  test('SourcePathOwnedByOtherOrgException omits foreign orgId from HTTP details', () => {
    const err = new SourcePathOwnedByOtherOrgException('/repos/shared', 'foreign-org-999');
    expect(err.ownerOrgId).toBe('foreign-org-999');

    const body = mapToErrorResponse(err, { path: '/api/orgs/org-a/sources' });
    expect(body.statusCode).toBe(403);
    expect(body.errorCode).toBe('SOURCE_PATH_OWNED_BY_OTHER_ORG');
    expect(body.details).toEqual({ path: '/repos/shared' });
    expect(JSON.stringify(body)).not.toContain('foreign-org-999');
  });

  test('ModelProviderException sanitizes details to driver, model, and status without raw upstream body', () => {
    const rawBody = `{"error":{"message":"upstream failure","trace":"${'x'.repeat(2000)}"}}`;
    const err = new ModelProviderException({
      driver: 'openai',
      model: 'tts-1',
      status: 503,
      body: rawBody,
    });
    expect(err.upstreamBody).toBe(rawBody);

    const body = mapToErrorResponse(err, { path: '/api/speech' });
    expect(body.statusCode).toBe(502);
    expect(body.errorCode).toBe('MODEL_PROVIDER_ERROR');
    expect(body.details).toEqual({ driver: 'openai', model: 'tts-1', status: 503 });
    expect((body.details as Record<string, unknown>).body).toBeUndefined();

    const noStatusErr = new ModelProviderException({
      driver: 'openai',
      model: 'tts-1',
      body: 'network reset',
    });
    const noStatusBody = mapToErrorResponse(noStatusErr, { path: '/api/speech' });
    expect(noStatusBody.statusCode).toBe(502);
    expect(noStatusBody.details).toEqual({ driver: 'openai', model: 'tts-1' });
  });
});
