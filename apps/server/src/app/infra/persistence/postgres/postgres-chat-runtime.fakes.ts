import type { SkillRegistry, SkillSummary } from 'harnesys';
import { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import {
  type HostConnectionRecord,
  HostConnectionRepositoryPort,
} from '../../../domain/host/host-connection-repository.port.ts';
import {
  type MembershipRecord,
  MembershipRepository,
} from '../../../domain/identity/membership-repository.port.ts';
import type { UpsertMembershipInput } from '../../../domain/identity/user-repository.port.ts';
import { PluginRuntimePort } from '../../../domain/plugin/plugin-runtime.port.ts';
import {
  type WorkspaceContainerEnsureInput,
  WorkspaceContainerPort,
  type WorkspaceContainerRef,
} from '../../../domain/process-runtime/workspace-container.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import {
  type AcquireSourcePathLockInput,
  SourcePathLockPort,
  type SourcePathLockRecord,
} from '../../../domain/source/path-lock.ts';
import { SourcePathOwnerPort } from '../../../domain/source/source-path-owner.port.ts';

export class NoopSkills implements SkillRegistry {
  async list(): Promise<SkillSummary[]> {
    return [];
  }
  async load(): Promise<unknown> {
    return null;
  }
  async loadFile(): Promise<never> {
    throw new Error('no skills');
  }
  reload(): void {}
}

export class FakePluginRuntime extends PluginRuntimePort {
  async bundle() {
    return {
      entries: [],
      skills: new NoopSkills(),
      mcpJson: { mcpServers: {} },
      agents: [],
      lspServers: [],
    };
  }
  invalidate(): void {}
}

export class FakePackRegistry extends PackRegistryPort {
  register(): void {}
  unregister(): void {}
  registrations() {
    return [];
  }
  find() {
    return undefined;
  }
  revision(): number {
    return 0;
  }
}

export class FakeSecrets extends SecretStorePort {
  async get(): Promise<string | null> {
    return null;
  }
  async set(): Promise<void> {}
  async delete(): Promise<void> {}
  async listKeys(): Promise<string[]> {
    return [];
  }
}

export class FakeContainers extends WorkspaceContainerPort {
  async ensure(_input: WorkspaceContainerEnsureInput): Promise<WorkspaceContainerRef> {
    throw new Error('containers are not used by the chat e2e');
  }
  async release(): Promise<void> {}
  async reconcile(): Promise<void> {}
  async probe(): Promise<boolean> {
    return false;
  }
  async describe(): Promise<null> {
    return null;
  }
}

export class FakeMemberships extends MembershipRepository {
  async upsert(_membership: UpsertMembershipInput): Promise<void> {}
  async upsertSync(_membership: MembershipRecord): Promise<void> {}
  async findByUserAndOrg(): Promise<MembershipRecord | null> {
    return null;
  }
  async listByUser(): Promise<MembershipRecord[]> {
    return [];
  }
  async listByOrg(): Promise<MembershipRecord[]> {
    return [];
  }
  async remove(): Promise<void> {}
}

export class FakeSourcePathLocks extends SourcePathLockPort {
  async acquire(input: AcquireSourcePathLockInput): Promise<SourcePathLockRecord> {
    return {
      orgId: input.orgId,
      hostId: input.hostId,
      operationId: input.operationId,
      kind: input.kind,
      sourceId: input.sourceId ?? null,
      worktreeId: input.worktreeId ?? null,
      phase: 'prepared',
      journal: [],
      acquiredAt: input.now,
      expiresAt: input.now,
    };
  }
  async find(): Promise<SourcePathLockRecord | null> {
    return null;
  }
  async setPhase(): Promise<void> {}
  async appendJournal(): Promise<void> {}
  async renew(): Promise<SourcePathLockRecord> {
    throw new Error('source path lock renew is not used by the chat e2e');
  }
  async release(): Promise<void> {}
  async findExpired(): Promise<SourcePathLockRecord[]> {
    return [];
  }
}

export class FakePathOwners extends SourcePathOwnerPort {
  async claim(): Promise<void> {}
  async release(): Promise<void> {}
  async releaseByOrg(): Promise<void> {}
  async findOwner(): Promise<null> {
    return null;
  }
}

export class FakeHostConnections extends HostConnectionRepositoryPort {
  async list(): Promise<HostConnectionRecord[]> {
    return [];
  }
  async findById(): Promise<HostConnectionRecord | null> {
    return null;
  }
  async findByName(): Promise<HostConnectionRecord | null> {
    return null;
  }
  async insert(): Promise<never> {
    throw new Error('host connections are not used by the chat e2e');
  }
  async update(): Promise<never> {
    throw new Error('host connections are not used by the chat e2e');
  }
  async remove(): Promise<void> {}
  async setNodeId(): Promise<void> {}
  async setStatus(): Promise<void> {}
  async setFacts(): Promise<void> {}
  async setFleet(): Promise<void> {}
  async setHostKeys(): Promise<void> {}
}
