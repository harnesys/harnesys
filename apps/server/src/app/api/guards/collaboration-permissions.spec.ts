import { describe, expect, test } from 'bun:test';
import { createGuardContext, ForbiddenException, getGuardClasses } from '@harnesys/brix';
import { type OrgRole, ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { AgentsController } from '../rest/agents.controller.ts';
import { ApprovalsController } from '../rest/approvals.controller.ts';
import { BoardsController } from '../rest/boards.controller.ts';
import { IssueAssignmentsController } from '../rest/issue-assignments.controller.ts';
import { IssueEscalationsController } from '../rest/issue-escalations.controller.ts';
import { IssuesController } from '../rest/issues.controller.ts';
import { LabelsController } from '../rest/labels.controller.ts';
import { NotificationsController } from '../rest/notifications.controller.ts';
import { OrgBackupController } from '../rest/org-backup.controller.ts';
import { TeamsController } from '../rest/teams.controller.ts';
import { ThreadsController } from '../rest/threads.controller.ts';
import { DeskReadGuard, DeskWriteGuard } from './desk-access.guard.ts';
import { OrgAccessGuard } from './org-access.guard.ts';
import { OrgUpdateGuard } from './org-update.guard.ts';
import { PRINCIPAL_CONTEXT_KEY } from './session.guard.ts';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

function context(role: OrgRole, principalOrgId = ORG_ID, requestOrgId = ORG_ID) {
  const ctx = createGuardContext(new Request(`http://localhost/api/orgs/${requestOrgId}/issues`));
  ctx.set(PRINCIPAL_CONTEXT_KEY, {
    kind: 'user',
    userId: 'user-1',
    orgId: principalOrgId,
    capabilities: [...ROLE_PRESETS[role]],
  });
  return ctx;
}

type ControllerClass = new (...args: never[]) => unknown;

function guarded(controller: ControllerClass, method: string): string[] {
  return getGuardClasses(controller, method).map((guard) => guard.name);
}

describe('collaboration write capabilities', () => {
  test('viewer reads and writes are split; every writer role can write', () => {
    for (const role of ['viewer', 'operator', 'admin', 'owner'] as const) {
      expect(new DeskReadGuard().canActivate(context(role))).toBe(true);
    }
    expect(() => new DeskWriteGuard().canActivate(context('viewer'))).toThrow(ForbiddenException);
    for (const role of ['operator', 'admin', 'owner'] as const) {
      expect(new DeskWriteGuard().canActivate(context(role))).toBe(true);
    }
  });

  test('thread controllers carry the org and desk read guards', () => {
    for (const method of [
      'list',
      'create',
      'createDm',
      'updatePolicy',
      'sendRun',
      'cancel',
      'retry',
    ]) {
      expect(guarded(ThreadsController, method)).toContain(DeskReadGuard.name);
      expect(guarded(ThreadsController, method)).toContain(OrgAccessGuard.name);
    }
  });

  test('a principal from another org cannot pass either guard', () => {
    expect(() =>
      new DeskWriteGuard().canActivate(context('owner', '22222222-2222-4222-8222-222222222222')),
    ).toThrow(ForbiddenException);
    expect(() =>
      new DeskReadGuard().canActivate(context('owner', '22222222-2222-4222-8222-222222222222')),
    ).toThrow(ForbiddenException);
  });

  test('issue and board controllers wire read and write guards on the audited paths', () => {
    for (const method of ['list', 'get', 'listIssueComments', 'listAttachments']) {
      expect(guarded(IssuesController, method)).toContain(DeskReadGuard.name);
    }
    for (const method of [
      'create',
      'commit',
      'update',
      'updateIssueStatus',
      'archive',
      'unarchive',
      'nudge',
      'createWorktree',
      'remove',
      'addIssueComment',
      'addIssueDependency',
      'removeIssueDependency',
      'upload',
      'addSource',
      'removeAttachment',
    ]) {
      expect(guarded(IssuesController, method)).toContain(DeskWriteGuard.name);
    }
    for (const method of [
      'create',
      'update',
      'addStatus',
      'reorderStatuses',
      'updateStatus',
      'removeStatus',
      'saveRule',
      'reorderRules',
      'removeRule',
      'archive',
      'unarchive',
      'delete',
    ]) {
      expect(guarded(BoardsController, method)).toContain(DeskWriteGuard.name);
    }
    expect(guarded(BoardsController, 'list')).toContain(DeskReadGuard.name);
    expect(guarded(BoardsController, 'previewRules')).toContain(DeskReadGuard.name);
    for (const method of ['create', 'update', 'delete']) {
      expect(guarded(LabelsController, method)).toContain(DeskWriteGuard.name);
    }
    for (const method of ['assign', 'unassign']) {
      expect(guarded(IssueAssignmentsController, method)).toContain(DeskWriteGuard.name);
    }
    expect(guarded(IssueEscalationsController, 'escalate')).toContain(DeskWriteGuard.name);
    expect(guarded(NotificationsController, 'list')).toContain(DeskReadGuard.name);
    expect(guarded(OrgBackupController, 'download')).toContain(OrgUpdateGuard.name);
    expect(guarded(OrgBackupController, 'database')).toContain(OrgUpdateGuard.name);
  });

  test('agent reads are viewer-safe and agent writes require desk.write', () => {
    for (const method of ['list', 'get', 'capabilities']) {
      expect(guarded(AgentsController, method)).toContain(OrgAccessGuard.name);
      expect(guarded(AgentsController, method)).toContain(DeskReadGuard.name);
      expect(guarded(AgentsController, method)).not.toContain(DeskWriteGuard.name);
    }
    for (const method of ['create', 'fromPreset', 'update', 'remove']) {
      expect(guarded(AgentsController, method)).toContain(OrgAccessGuard.name);
      expect(guarded(AgentsController, method)).toContain(DeskReadGuard.name);
      expect(guarded(AgentsController, method)).toContain(DeskWriteGuard.name);
    }
    expect(new DeskReadGuard().canActivate(context('viewer'))).toBe(true);
    expect(() => new DeskWriteGuard().canActivate(context('viewer'))).toThrow(ForbiddenException);
    expect(() =>
      new DeskReadGuard().canActivate(context('viewer', '22222222-2222-4222-8222-222222222222')),
    ).toThrow(ForbiddenException);
    expect(() =>
      new DeskWriteGuard().canActivate(context('owner', '22222222-2222-4222-8222-222222222222')),
    ).toThrow(ForbiddenException);
    for (const role of ['operator', 'admin', 'owner'] as const) {
      expect(new DeskWriteGuard().canActivate(context(role))).toBe(true);
    }
  });

  test('approval creation and team creation require membership and desk.write', () => {
    expect(guarded(ApprovalsController, 'create')).toContain(OrgAccessGuard.name);
    expect(guarded(ApprovalsController, 'create')).toContain(DeskWriteGuard.name);
    expect(guarded(TeamsController, 'create')).toContain(OrgAccessGuard.name);
    expect(guarded(TeamsController, 'create')).toContain(DeskWriteGuard.name);
    expect(() => new DeskWriteGuard().canActivate(context('viewer'))).toThrow(ForbiddenException);
    for (const role of ['operator', 'admin', 'owner'] as const) {
      expect(new DeskWriteGuard().canActivate(context(role))).toBe(true);
    }
  });
});
