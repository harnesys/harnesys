import { describe, expect, test } from 'bun:test';
import { OrgExecutionSnapshotSchema } from '@harnesys/contracts';
import {
  decideSnapshotApply,
  hasCurrentSnapshotSchema,
  isReplicaReadyForRevision,
} from './org-execution-snapshot.apply.ts';

function currentSnapshot(revision: number) {
  return OrgExecutionSnapshotSchema.parse({
    schemaVersion: 2,
    revision,
    agents: [],
    sources: [],
    repositoryWorktrees: [],
    hosts: [],
    connections: [],
    providers: [],
    models: [],
    fileAccessRules: [],
    runtime: { skillsSourceAutoLoad: true, timezone: 'UTC', browser: { defaultEngine: 'auto' } },
  });
}

describe('decideSnapshotApply', () => {
  test('refuses legacy schemaVersion 1 snapshot', () => {
    const decision = decideSnapshotApply({
      schemaVersion: 1,
      revision: 3,
      agents: [],
      sources: [],
      providers: [],
      models: [],
      runtime: { skillsSourceAutoLoad: true, timezone: 'UTC', browser: { defaultEngine: 'auto' } },
    });
    expect(decision.status).toBe('incompatible');
    expect(decision.revision).toBe(3);
    expect(decision.snapshot).toBeNull();
  });

  test('accepts current schemaVersion 2 snapshot', () => {
    const decision = decideSnapshotApply(currentSnapshot(4));
    expect(decision.status).toBe('accepted');
    expect(decision.revision).toBe(4);
    expect(decision.snapshot?.revision).toBe(4);
  });

  test('refuses incompatible schemaVersion', () => {
    const decision = decideSnapshotApply({ ...currentSnapshot(2), schemaVersion: 99 });
    expect(decision.status).toBe('incompatible');
    expect(decision.revision).toBe(2);
    expect(decision.snapshot).toBeNull();
  });

  test('ready only when accepted revision matches and the payload parses as current schema', () => {
    const payload = currentSnapshot(4);
    expect(isReplicaReadyForRevision({ revision: 4, status: 'accepted', payload }, 4)).toBe(true);
    expect(isReplicaReadyForRevision({ revision: 4, status: 'accepted', payload }, 3)).toBe(false);
    expect(isReplicaReadyForRevision({ revision: 4, status: 'incompatible', payload }, 4)).toBe(
      false,
    );
    expect(
      isReplicaReadyForRevision(
        { revision: 4, status: 'accepted', payload: { schemaVersion: 1 } },
        4,
      ),
    ).toBe(false);
    expect(isReplicaReadyForRevision(null, 1)).toBe(false);
  });

  test('detects legacy payloads', () => {
    expect(hasCurrentSnapshotSchema(currentSnapshot(1))).toBe(true);
    expect(hasCurrentSnapshotSchema({ schemaVersion: 1, revision: 1 })).toBe(false);
  });
});
