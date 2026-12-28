import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { hashMcpToken, MCP_TOKEN_FILE_NAME, ScopedTokenStore } from './scoped-token.ts';

function tempLayout(): { layout: HostFsLayoutPort; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'harnesys-mcp-token-'));
  const layout = {
    orgDir: (orgId: string) => join(root, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(root, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
  return { layout, root };
}

describe('ScopedTokenStore', () => {
  test('issues hmt_ tokens stored hashed at 0600 and verifies scoped principals', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const issued = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        threadId: 'thread-1',
        label: 'external harness',
        scopes: { allowTools: ['read_file', 'read_file', ''], denyTools: ['shell'] },
      });
      expect(issued.token.startsWith('hmt_')).toBe(true);
      expect(issued.record.scopes).toEqual({
        allowTools: ['read_file'],
        denyTools: ['shell'],
      });
      expect('hash' in issued.record).toBe(false);
      const filePath = join(root, 'orgs', 'org-1', MCP_TOKEN_FILE_NAME);
      const raw = readFileSync(filePath, 'utf8');
      expect(raw).not.toContain(issued.token);
      expect(raw).toContain(hashMcpToken(issued.token));
      expect(statSync(filePath).mode & 0o777).toBe(0o600);

      const principal = await store.verify('org-1', issued.token);
      expect(principal).toEqual({
        tokenId: issued.record.id,
        orgId: 'org-1',
        agentId: 'agent-1',
        threadId: 'thread-1',
        label: 'external harness',
        scopes: { allowTools: ['read_file'], denyTools: ['shell'] },
      });

      expect(await store.verify('org-2', issued.token)).toBeNull();
      expect(await store.verify('org-1', `${issued.token}-tampered`)).toBeNull();
      expect(await store.verify('org-1', 'not-a-token')).toBeNull();

      const listed = await store.list('org-1');
      expect(listed).toHaveLength(1);
      expect(listed[0]?.id).toBe(issued.record.id);
      expect(listed[0]?.threadId).toBe('thread-1');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('revokes tokens idempotently and rejects unknown ids and expired tokens', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const issued = await store.issue({ orgId: 'org-1', agentId: 'agent-1' });
      expect(issued.record.label).toBeNull();
      expect(issued.record.expiresAt).toBeNull();
      expect(issued.record.revokedAt).toBeNull();

      expect(await store.revoke('org-1', 'missing')).toBe(false);
      expect(await store.revoke('org-1', issued.record.id)).toBe(true);
      expect(await store.revoke('org-1', issued.record.id)).toBe(true);
      expect(await store.verify('org-1', issued.token)).toBeNull();
      expect((await store.list('org-1'))[0]?.revokedAt).not.toBeNull();

      const shortLived = await store.issue({
        orgId: 'org-1',
        agentId: 'agent-1',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
      expect(await store.verify('org-1', shortLived.token)).not.toBeNull();

      await expect(
        store.issue({
          orgId: 'org-1',
          agentId: 'agent-1',
          expiresAt: 'not-a-date',
        }),
      ).rejects.toThrow('expiresAt');
      await expect(
        store.issue({
          orgId: 'org-1',
          agentId: 'agent-1',
          expiresAt: new Date(Date.now() - 60_000).toISOString(),
        }),
      ).rejects.toThrow('future');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('defaults scopes to empty and treats malformed token files as unverifiable', async () => {
    const { layout, root } = tempLayout();
    try {
      const store = new ScopedTokenStore(layout);
      const issued = await store.issue({ orgId: 'org-1', agentId: 'agent-1' });
      expect(issued.record.scopes).toEqual({});
      const principal = await store.verify('org-1', issued.token);
      expect(principal?.threadId).toBeUndefined();
      expect(principal?.scopes).toEqual({});

      layout.ensureOrgDir('org-broken');
      const brokenPath = join(root, 'orgs', 'org-broken', MCP_TOKEN_FILE_NAME);
      await Bun.write(brokenPath, '{not json');
      expect(await store.verify('org-broken', issued.token)).toBeNull();
      await expect(store.list('org-broken')).rejects.toThrow('malformed');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
