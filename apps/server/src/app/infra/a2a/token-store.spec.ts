import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempLayout } from './a2a.spec-fixtures.ts';
import { A2ATokenStore, hashA2AToken } from './token-store.ts';
import { A2ATokenVerifier, assertA2ACapability } from './token-verifier.ts';
import { A2AAuthError } from './types.ts';

describe('A2A token store and verifier', () => {
  test('issues hashed org/agent-scoped tokens that verify and fail closed', async () => {
    const { layout, cleanup } = tempLayout();
    try {
      const store = new A2ATokenStore(layout);
      const verifier = new A2ATokenVerifier(store);
      const issued = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        subjectUserId: 'user-1',
        label: 'integration',
      });
      expect(issued.token.startsWith('hsa2a_')).toBe(true);
      expect(issued.record.capabilities).toEqual(['desk.read', 'desk.write']);
      expect('tokenHash' in issued.record).toBe(false);
      const storedFile = readFileSync(
        join(layout.orgDataDir('org-1'), 'a2a', 'tokens.json'),
        'utf8',
      );
      expect(storedFile).not.toContain(issued.token);
      expect(storedFile).toContain(hashA2AToken(issued.token));

      const auth = await verifier.verify({
        authorization: `Bearer ${issued.token}`,
        orgId: 'org-1',
        agentId: 'agent-1',
      });
      expect(auth.principal).toEqual({
        kind: 'user',
        userId: 'user-1',
        orgId: 'org-1',
        capabilities: ['desk.read', 'desk.write'],
        isHostAdmin: false,
      });
      assertA2ACapability(auth, 'desk.write');

      await expect(
        verifier.verify({
          authorization: `Bearer ${issued.token}`,
          orgId: 'org-1',
          agentId: 'agent-2',
        }),
      ).rejects.toBeInstanceOf(A2AAuthError);
      await expect(
        verifier.verify({ authorization: null, orgId: 'org-1', agentId: 'agent-1' }),
      ).rejects.toBeInstanceOf(A2AAuthError);
      await expect(
        verifier.verify({
          authorization: 'Bearer hsa2a_not-a-real-token',
          orgId: 'org-1',
          agentId: 'agent-1',
        }),
      ).rejects.toBeInstanceOf(A2AAuthError);

      expect(await store.list('org-1', 'agent-1')).toHaveLength(1);
      expect(await store.revoke('org-1', 'agent-1', issued.record.id)).toBe(true);
      await expect(
        verifier.verify({
          authorization: `Bearer ${issued.token}`,
          orgId: 'org-1',
          agentId: 'agent-1',
        }),
      ).rejects.toBeInstanceOf(A2AAuthError);
    } finally {
      cleanup();
    }
  });

  test('enforces scoped capabilities', async () => {
    const { layout, cleanup } = tempLayout();
    try {
      const store = new A2ATokenStore(layout);
      const verifier = new A2ATokenVerifier(store);
      const issued = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        subjectUserId: 'user-1',
        capabilities: ['desk.read'],
      });
      const auth = await verifier.verify({
        authorization: `Bearer ${issued.token}`,
        orgId: 'org-1',
        agentId: 'agent-1',
      });
      expect(() => assertA2ACapability(auth, 'desk.write')).toThrow(A2AAuthError);
    } finally {
      cleanup();
    }
  });
});
