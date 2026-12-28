import 'reflect-metadata';
import { APP_GUARD, buildHono, Container } from '@harnesys/brix';
import { Hono } from 'hono';
import { CreatePermissionRuleUseCase } from '../../application/approvals/create-permission-rule.use-case.ts';
import { ListPermissionRulesUseCase } from '../../application/approvals/list-permission-rules.use-case.ts';
import { RevokePermissionRuleUseCase } from '../../application/approvals/revoke-permission-rule.use-case.ts';
import { DeleteAccountUseCase } from '../../application/apps/accounts/delete-account.use-case.ts';
import {
  GetAccountUseCase,
  ListAccountsUseCase,
} from '../../application/apps/accounts/list-account.use-case.ts';
import { UpdateAccountUseCase } from '../../application/apps/accounts/update-account.use-case.ts';
import { VerifyAccountUseCase } from '../../application/apps/accounts/verify-account.use-case.ts';
import { CreateAppUseCase } from '../../application/apps/apps/create-app.use-case.ts';
import { DeleteAppUseCase } from '../../application/apps/apps/delete-app.use-case.ts';
import { GetAppUseCase, ListAppsUseCase } from '../../application/apps/apps/list-app.use-case.ts';
import { UpdateAppUseCase } from '../../application/apps/apps/update-app.use-case.ts';
import { VerifyAppUseCase } from '../../application/apps/apps/verify-app.use-case.ts';
import {
  GetContentGuardStatusUseCase,
  InspectContentGuardUseCase,
  TrustGuardPathUseCase,
  UpdateContentGuardUseCase,
} from '../../application/content-guard/content-guard.use-cases.ts';
import {
  ClearGuardFindingsUseCase,
  ListGuardFindingsUseCase,
  ListGuardReleasesUseCase,
  ReleaseGuardFindingUseCase,
  RevokeGuardFindingUseCase,
  RevokeGuardReleaseUseCase,
} from '../../application/content-guard/guard-findings.use-cases.ts';
import { CreateFileAccessRuleUseCase } from '../../application/file-access/create-file-access-rule.use-case.ts';
import { DeleteFileRuleUseCase } from '../../application/file-access/delete-file-rule.use-case.ts';
import { ListFileRulesUseCase } from '../../application/file-access/list-file-rules.use-case.ts';
import { hashToken } from '../../application/identity/hash-token.ts';
import { CreateModePresetUseCase } from '../../application/mode-presets/create-mode-preset.use-case.ts';
import { DeleteModePresetUseCase } from '../../application/mode-presets/delete-mode-preset.use-case.ts';
import { ListModePresetsUseCase } from '../../application/mode-presets/list-mode-presets.use-case.ts';
import { UpdateModePresetUseCase } from '../../application/mode-presets/update-mode-preset.use-case.ts';
import { DeletePresetUseCase } from '../../application/presets/delete-preset.use-case.ts';
import { ExportPresetUseCase } from '../../application/presets/export-preset.use-case.ts';
import { GetPresetUseCase } from '../../application/presets/get-preset.use-case.ts';
import { ImportPresetsUseCase } from '../../application/presets/import-presets.use-case.ts';
import { ListPresetsUseCase } from '../../application/presets/list-presets.use-case.ts';
import { SavePresetUseCase } from '../../application/presets/save-preset.use-case.ts';
import { CreateExternalPreviewUseCase } from '../../application/preview/create-external-preview.use-case.ts';
import { CreateProxyPreviewUseCase } from '../../application/preview/create-proxy-preview.use-case.ts';
import { CreateStaticPreviewUseCase } from '../../application/preview/create-static-preview.use-case.ts';
import { DeletePreviewUseCase } from '../../application/preview/delete-preview.use-case.ts';
import { ListPreviewPortsUseCase } from '../../application/preview/list-preview-ports.use-case.ts';
import { ListPreviewsUseCase } from '../../application/preview/list-previews.use-case.ts';
import {
  type MembershipRecord,
  MembershipRepository,
} from '../../domain/identity/membership-repository.port.ts';
import { type OrgRole, ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { type SessionRecord, SessionStore } from '../../domain/identity/session-store.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { AccountsController } from '../rest/accounts.controller.ts';
import { AppsController } from '../rest/apps.controller.ts';
import { ContentGuardController } from '../rest/content-guard.controller.ts';
import { FileRulesController } from '../rest/file-rules.controller.ts';
import { ModePresetsController } from '../rest/mode-presets.controller.ts';
import { PermissionRulesController } from '../rest/permission-rules.controller.ts';
import { PresetsController } from '../rest/presets.controller.ts';
import { PreviewController } from '../rest/preview.controller.ts';
import { DeskReadGuard, DeskWriteGuard } from './desk-access.guard.ts';
import { HostAdminGuard } from './host-admin.guard.ts';
import { OrgAccessGuard } from './org-access.guard.ts';
import { AgentManageGuard } from './org-capability.guard.ts';
import { membershipsFor, ORG_A, ORG_B, userRecord, usersFor } from './org-isolation.fixtures.ts';
import { OrgUpdateGuard } from './org-update.guard.ts';
import { SessionGuard } from './session.guard.ts';

export type ActorKey = 'viewer' | 'operator' | 'admin' | 'owner' | 'hostAdmin' | 'orgBOwner';

class MultiSessionStore extends SessionStore {
  constructor(private readonly byHash: Map<string, SessionRecord>) {
    super();
  }

  async findByAccessHash(accessHash: string): Promise<SessionRecord | null> {
    return this.byHash.get(accessHash) ?? null;
  }

  async createFamily(): Promise<void> {}
  async rotate(): Promise<void> {}
  async consumeRefresh(): Promise<void> {}
  async revokeFamily(): Promise<void> {}
  async revokeUserFamilies(): Promise<void> {}
  async revokeUserFamiliesExcept(): Promise<void> {}
  async listActiveByUser() {
    return [];
  }
  async findByRefreshHash() {
    return null;
  }
  async findConsumedRefresh() {
    return null;
  }
  async replaceAccessHash(): Promise<void> {}
}

function makeMembership(userId: string, orgId: string, role: OrgRole): MembershipRecord {
  return {
    userId,
    orgId,
    capabilities: [...ROLE_PRESETS[role]],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeSession(accessHash: string, userId: string, orgId: string): SessionRecord {
  const now = Date.now();
  return {
    id: `session-${userId}`,
    familyId: `family-${userId}`,
    userId,
    orgId,
    refreshHash: `refresh-${userId}`,
    accessHash,
    createdAt: new Date(now - 60_000).toISOString(),
    lastUsedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    absoluteExpiresAt: new Date(now + 60_000).toISOString(),
    revokedAt: null,
    revokedReason: null,
  };
}

export interface ControllerRbacHarness {
  request: (
    actor: ActorKey,
    method: string,
    path: string,
    body?: unknown,
    contentType?: string,
  ) => Promise<Response>;
  executed: () => string[];
}

export async function createControllerRbacHarness(): Promise<ControllerRbacHarness> {
  const tokens: Record<ActorKey, string> = {
    viewer: 'tok-viewer-a',
    operator: 'tok-operator-a',
    admin: 'tok-admin-a',
    owner: 'tok-owner-a',
    hostAdmin: 'tok-host-admin',
    orgBOwner: 'tok-owner-b',
  };

  let lastExecuted: string[] = [];
  const asyncStub = (name: string, result: unknown = { ok: true }) => ({
    execute: (..._args: unknown[]) => {
      lastExecuted.push(name);
      return Promise.resolve(result);
    },
  });
  const syncStub = (name: string, result: unknown = { ok: true }) => ({
    execute: (..._args: unknown[]) => {
      lastExecuted.push(name);
      return result;
    },
  });

  const actors: Array<{
    key: ActorKey;
    userId: string;
    orgId: string;
    role: OrgRole;
    hostAdmin?: boolean;
  }> = [
    { key: 'viewer', userId: 'u-viewer', orgId: ORG_A, role: 'viewer' },
    { key: 'operator', userId: 'u-operator', orgId: ORG_A, role: 'operator' },
    { key: 'admin', userId: 'u-admin', orgId: ORG_A, role: 'admin' },
    { key: 'owner', userId: 'u-owner', orgId: ORG_A, role: 'owner' },
    { key: 'hostAdmin', userId: 'u-host-admin', orgId: ORG_A, role: 'owner', hostAdmin: true },
    { key: 'orgBOwner', userId: 'u-owner-b', orgId: ORG_B, role: 'owner' },
  ];

  const sessions = new Map<string, SessionRecord>();
  for (const actor of actors) {
    const hash = await hashToken(tokens[actor.key]);
    sessions.set(hash, makeSession(hash, actor.userId, actor.orgId));
  }

  const memberships = membershipsFor(
    actors.map((actor) => makeMembership(actor.userId, actor.orgId, actor.role)),
  );
  const users = usersFor(actors.map((actor) => userRecord(actor.userId, actor.hostAdmin === true)));

  const api = buildHono({
    modules: [
      {
        module: class ControllerRbacTestModule {},
        controllers: [
          ModePresetsController,
          PresetsController,
          ContentGuardController,
          PermissionRulesController,
          FileRulesController,
          AppsController,
          AccountsController,
          PreviewController,
        ],
        providers: [
          { provide: SessionStore, useValue: new MultiSessionStore(sessions) },
          { provide: MembershipRepository, useValue: memberships },
          { provide: UserRepository, useValue: users },
          { provide: APP_GUARD, useClass: SessionGuard },
          OrgAccessGuard,
          DeskReadGuard,
          DeskWriteGuard,
          AgentManageGuard,
          OrgUpdateGuard,
          HostAdminGuard,
          {
            provide: ListModePresetsUseCase,
            useValue: asyncStub('modePresets.list', { items: [] }),
          },
          { provide: CreateModePresetUseCase, useValue: asyncStub('modePresets.create') },
          { provide: UpdateModePresetUseCase, useValue: asyncStub('modePresets.update') },
          {
            provide: DeleteModePresetUseCase,
            useValue: asyncStub('modePresets.delete', undefined),
          },
          { provide: ListPresetsUseCase, useValue: asyncStub('presets.list', { items: [] }) },
          { provide: GetPresetUseCase, useValue: asyncStub('presets.get') },
          { provide: SavePresetUseCase, useValue: asyncStub('presets.save') },
          { provide: DeletePresetUseCase, useValue: asyncStub('presets.delete', undefined) },
          {
            provide: ExportPresetUseCase,
            useValue: asyncStub('presets.export', {
              bytes: new Uint8Array([1, 2, 3]),
              contentType: 'application/octet-stream',
              fileName: 'preset.tgz',
            }),
          },
          {
            provide: ImportPresetsUseCase,
            useValue: asyncStub('presets.import', { imported: [] }),
          },
          { provide: GetContentGuardStatusUseCase, useValue: asyncStub('contentGuard.status') },
          { provide: UpdateContentGuardUseCase, useValue: asyncStub('contentGuard.update') },
          { provide: InspectContentGuardUseCase, useValue: asyncStub('contentGuard.scan') },
          { provide: TrustGuardPathUseCase, useValue: asyncStub('contentGuard.trust') },
          { provide: ListGuardFindingsUseCase, useValue: asyncStub('contentGuard.listFindings') },
          { provide: ClearGuardFindingsUseCase, useValue: asyncStub('contentGuard.clearFindings') },
          {
            provide: ReleaseGuardFindingUseCase,
            useValue: asyncStub('contentGuard.releaseFinding'),
          },
          { provide: RevokeGuardFindingUseCase, useValue: asyncStub('contentGuard.revokeFinding') },
          { provide: ListGuardReleasesUseCase, useValue: asyncStub('contentGuard.listReleases') },
          { provide: RevokeGuardReleaseUseCase, useValue: asyncStub('contentGuard.revokeRelease') },
          {
            provide: ListPermissionRulesUseCase,
            useValue: asyncStub('permissionRules.list', { items: [] }),
          },
          {
            provide: CreatePermissionRuleUseCase,
            useValue: asyncStub('permissionRules.create', undefined),
          },
          {
            provide: RevokePermissionRuleUseCase,
            useValue: asyncStub('permissionRules.revoke', undefined),
          },
          { provide: ListFileRulesUseCase, useValue: asyncStub('fileRules.list', { items: [] }) },
          { provide: CreateFileAccessRuleUseCase, useValue: asyncStub('fileRules.create') },
          { provide: DeleteFileRuleUseCase, useValue: asyncStub('fileRules.delete', undefined) },
          { provide: ListAppsUseCase, useValue: asyncStub('apps.list', { apps: [] }) },
          { provide: GetAppUseCase, useValue: asyncStub('apps.get', { app: {} }) },
          { provide: CreateAppUseCase, useValue: asyncStub('apps.create', { app: {} }) },
          { provide: UpdateAppUseCase, useValue: asyncStub('apps.update', { app: {} }) },
          { provide: DeleteAppUseCase, useValue: asyncStub('apps.delete', undefined) },
          { provide: VerifyAppUseCase, useValue: asyncStub('apps.verify', { ok: true }) },
          { provide: ListAccountsUseCase, useValue: asyncStub('accounts.list', { accounts: [] }) },
          { provide: GetAccountUseCase, useValue: asyncStub('accounts.get', { account: {} }) },
          {
            provide: UpdateAccountUseCase,
            useValue: asyncStub('accounts.update', { account: {} }),
          },
          { provide: DeleteAccountUseCase, useValue: asyncStub('accounts.delete', undefined) },
          { provide: VerifyAccountUseCase, useValue: asyncStub('accounts.verify', { ok: true }) },
          { provide: ListPreviewsUseCase, useValue: syncStub('preview.list', { sessions: [] }) },
          { provide: ListPreviewPortsUseCase, useValue: asyncStub('preview.ports', { ports: [] }) },
          {
            provide: CreateStaticPreviewUseCase,
            useValue: asyncStub('preview.createStatic', { id: 'p-1' }),
          },
          {
            provide: CreateProxyPreviewUseCase,
            useValue: syncStub('preview.createProxy', { id: 'p-2' }),
          },
          {
            provide: CreateExternalPreviewUseCase,
            useValue: asyncStub('preview.createExternal', { id: 'p-3' }),
          },
          { provide: DeletePreviewUseCase, useValue: syncStub('preview.delete', { ok: true }) },
        ],
      },
    ],
    container: new Container(),
  });

  const app = new Hono();
  app.route('/api', api);

  return {
    async request(actor, method, path, body, contentType = 'application/json') {
      lastExecuted = [];
      const headers: Record<string, string> = {
        Authorization: `Bearer ${tokens[actor]}`,
      };
      let payload: string | Uint8Array | undefined;
      if (body !== undefined) {
        headers['Content-Type'] = contentType;
        payload =
          typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
      }
      return await app.fetch(
        new Request(`http://localhost/api${path}`, { method, headers, body: payload }),
      );
    },
    executed: () => [...lastExecuted],
  };
}
