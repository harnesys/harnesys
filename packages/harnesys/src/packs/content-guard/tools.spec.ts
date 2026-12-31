import { describe, expect, test } from 'bun:test';
import {
  type ClearGuardFindingsResponse,
  type ContentGuardStatus,
  DEFAULT_GUARD_POLICY,
  type GuardFinding,
  type GuardFindingsQuery,
  type GuardInspection,
  type GuardPolicy,
  type GuardScanBody,
  type ListGuardFindingsResponse,
  type ListGuardReleasesResponse,
  type ReleaseGuardFindingResponse,
  type RevokeGuardReleaseResponse,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { ContentGuardAdminPort } from '../../ports/content-guard-admin.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { toolSideEffectFor } from '../../ports/tools.ts';
import { createContentGuardTools } from './tools.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};
const CTX: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

class FakeGuardPort extends ContentGuardAdminPort {
  policy: GuardPolicy = { ...DEFAULT_GUARD_POLICY, enabled: true };
  calls: Array<{ method: string; args: unknown[] }> = [];

  private statusOf(): ContentGuardStatus {
    return {
      policy: this.policy,
      decisionModel: null,
      spendToday: { calls: 0, usd: 0 },
      checks: { instructions: 'judge', rules: [], criteria: [] },
    };
  }

  async status(): Promise<ContentGuardStatus> {
    this.calls.push({ method: 'status', args: [] });
    return this.statusOf();
  }

  async update(_orgId: string, policy: GuardPolicy): Promise<ContentGuardStatus> {
    this.calls.push({ method: 'update', args: [policy] });
    this.policy = policy;
    return this.statusOf();
  }

  async trustPath(_orgId: string, path: string): Promise<ContentGuardStatus> {
    this.calls.push({ method: 'trustPath', args: [path] });
    return this.statusOf();
  }

  async scan(_orgId: string, body: GuardScanBody, scope?: unknown): Promise<GuardInspection> {
    this.calls.push({ method: 'scan', args: [body, scope] });
    return { hits: [], threshold: 0.75, flagged: false };
  }

  async listFindings(
    _orgId: string,
    query: GuardFindingsQuery,
  ): Promise<ListGuardFindingsResponse> {
    this.calls.push({ method: 'listFindings', args: [query] });
    return {
      findings: [],
      counts: {
        total: 0,
        flagged: 0,
        quarantined: 0,
        released: 0,
        skipped: 0,
        last24h: 0,
        last7d: 0,
      },
    };
  }

  async clearFindings(): Promise<ClearGuardFindingsResponse> {
    this.calls.push({ method: 'clearFindings', args: [] });
    return { deleted: 3 };
  }

  async releaseFinding(input: {
    orgId: string;
    findingId: string;
    releasedBy?: string;
  }): Promise<ReleaseGuardFindingResponse> {
    this.calls.push({ method: 'releaseFinding', args: [input] });
    return { finding: { id: input.findingId } as GuardFinding };
  }

  async revokeFinding(): Promise<ReleaseGuardFindingResponse> {
    throw new Error('not used');
  }

  async listReleases(): Promise<ListGuardReleasesResponse> {
    this.calls.push({ method: 'listReleases', args: [] });
    return { releases: [] };
  }

  async revokeRelease(_orgId: string, contentHash: string): Promise<RevokeGuardReleaseResponse> {
    this.calls.push({ method: 'revokeRelease', args: [contentHash] });
    return { revoked: true };
  }
}

function guardTools() {
  const port = new FakeGuardPort();
  const tool = createContentGuardTools({ guard: port, resolveScope: () => SCOPE }).find(
    (entry) => entry.name === 'content_guard',
  );
  if (tool === undefined) {
    throw new Error('content_guard tool missing');
  }
  return { tool, port };
}

describe('content_guard tool', () => {
  test('status, scan and findings map scope and filters', async () => {
    const { tool, port } = guardTools();
    await expect(tool.execute({ action: 'status' }, CTX)).resolves.toMatchObject({
      policy: { enabled: true },
    });
    await expect(
      tool.execute({ action: 'scan', text: 'hello', tool: 'gmail_message', target: '/x' }, CTX),
    ).resolves.toEqual({ hits: [], threshold: 0.75, flagged: false });
    expect(port.calls.find((call) => call.method === 'scan')?.args[1]).toEqual({
      agentId: 'agent-1',
      threadId: 'thread-1',
    });
    await tool.execute(
      {
        action: 'scan',
        text: 'hello',
        scope: { triggerId: 'org-1/trigger-1' },
      },
      CTX,
    );
    expect(port.calls.filter((call) => call.method === 'scan').at(-1)?.args[1]).toEqual({
      triggerId: 'org-1/trigger-1',
    });
    await expect(
      tool.execute({ action: 'findings', seam: 'trigger_event', findingAction: 'block' }, CTX),
    ).resolves.toMatchObject({ findings: [] });
    expect(port.calls.find((call) => call.method === 'listFindings')?.args[0]).toEqual({
      seam: 'trigger_event',
      action: 'block',
      limit: 50,
    });
  });

  test('update merges a partial patch over the current policy', async () => {
    const { tool, port } = guardTools();
    const result = (await tool.execute(
      { action: 'update', patch: { mode: 'enforce', seams: { trigger_event: false } } },
      CTX,
    )) as ContentGuardStatus;
    expect(result.policy.mode).toBe('enforce');
    expect(result.policy.seams.trigger_event).toBe(false);
    expect(result.policy.seams.tool_output).toBe(true);
    expect(port.calls[0]?.method).toBe('status');
    expect(port.calls[1]?.method).toBe('update');
  });

  test('clear findings requires confirm and release records the agent as releaser', async () => {
    const { tool, port } = guardTools();
    await expect(tool.execute({ action: 'findings_clear' }, CTX)).resolves.toMatchObject({
      error: expect.stringContaining('confirm=true'),
    });
    await expect(tool.execute({ action: 'findings_clear', confirm: true }, CTX)).resolves.toEqual({
      deleted: 3,
    });
    await tool.execute({ action: 'finding_release', findingId: 'f-1' }, CTX);
    expect(port.calls.find((call) => call.method === 'releaseFinding')?.args[0]).toEqual({
      orgId: 'org-1',
      findingId: 'f-1',
      releasedBy: 'agent:agent-1',
    });
  });

  test('side effects distinguish reads, writes and destructive actions', () => {
    const { tool } = guardTools();
    expect(toolSideEffectFor(tool, { action: 'status' })).toBe('read');
    expect(toolSideEffectFor(tool, { action: 'update' })).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'findings_clear' })).toBe('destructive');
  });
});
