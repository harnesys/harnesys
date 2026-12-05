import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IssueAttachmentRecord } from '../../domain/issue/issue.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createTestLayout } from './board-repository.test-layout.ts';
import { IssueAttachmentRepositoryAdapter } from './issue-attachment-repository.adapter.ts';

const ORG_ID = 'org-1';
const NOW = new Date().toISOString();

function attachment(issueId: string, id: string): IssueAttachmentRecord {
  return {
    id,
    orgId: ORG_ID,
    issueId,
    kind: 'file',
    name: `${id}.txt`,
    mediaType: 'text/plain',
    kindMedia: 'file',
    sizeBytes: 1,
    path: null,
    sourceId: null,
    sourcePath: null,
    createdAt: NOW,
  };
}

describe('IssueAttachmentRepositoryAdapter.countsByIssue', () => {
  let home: string;
  let layout: HostFsLayoutPort;
  let attachments: IssueAttachmentRepositoryPort;
  const boardId = crypto.randomUUID();
  const issueA = crypto.randomUUID();
  const issueB = crypto.randomUUID();

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-issue-attachments-'));
    layout = createTestLayout(home);
    layout.ensureOrgDir(ORG_ID);
    const provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    const session = await provider.openOrg(ORG_ID);
    await session.kysely
      .insertInto('issue_boards')
      .values({
        id: boardId,
        org_id: ORG_ID,
        name: 'board',
        description: '',
        color: '#6366f1',
        icon: 'kanban-square',
        status: 'active',
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    for (const issueId of [issueA, issueB]) {
      await session.kysely
        .insertInto('issues')
        .values({
          id: issueId,
          org_id: ORG_ID,
          board_id: boardId,
          title: issueId,
          description: '',
          status_key: 'todo',
          priority: 3,
          type: 'task',
          labels: '[]',
          fire_trail: '[]',
          created_at: NOW,
          updated_at: NOW,
        })
        .execute();
    }
    attachments = new IssueAttachmentRepositoryAdapter(provider);
    await attachments.insert(attachment(issueA, crypto.randomUUID()));
    await attachments.insert(attachment(issueA, crypto.randomUUID()));
    await attachments.insert(attachment(issueB, crypto.randomUUID()));
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  afterEach(() => {
    unbindOrgTransactions();
  });

  test('counts attachments per issue in one grouped query', async () => {
    expect(await attachments.countsByIssue(ORG_ID)).toEqual(
      expect.arrayContaining([
        { issueId: issueA, count: 2 },
        { issueId: issueB, count: 1 },
      ]),
    );
  });
});
