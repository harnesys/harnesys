import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { ApproveSkillProposalUseCase } from '../../application/skills/approve-skill-proposal.use-case.ts';
import { CreateSkillProposalUseCase } from '../../application/skills/create-skill-proposal.use-case.ts';
import { DiffOrgSkillVersionsUseCase } from '../../application/skills/diff-org-skill-versions.use-case.ts';
import { RejectSkillProposalUseCase } from '../../application/skills/reject-skill-proposal.use-case.ts';
import { RollbackOrgSkillUseCase } from '../../application/skills/rollback-org-skill.use-case.ts';
import { UpdateOrgSkillUseCase } from '../../application/skills/update-org-skill.use-case.ts';
import {
  OrgAudit,
  type OrgAuditPage,
  type OrgAuditRow,
} from '../../domain/fleet/org-audit.port.ts';
import { SkillValidationException } from '../../domain/skills/skills.error.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { FakeEvents, FakePluginRuntime } from './install-repo-skills.fakes.ts';
import { OrgSkillsAdapter } from './org-skills.adapter.ts';
import { SkillProposalsAdapter } from './skill-proposals.adapter.ts';

const ORG = 'o1';
const ACTOR = 'user:owner';

let base: string;
let layout: HostFsLayoutAdapter;
let skills: OrgSkillsAdapter;
let proposals: SkillProposalsAdapter;
let runtime: FakePluginRuntime;
let events: FakeEvents;
let updateSkill: UpdateOrgSkillUseCase;
let rollbackSkill: RollbackOrgSkillUseCase;
let diffVersions: DiffOrgSkillVersionsUseCase;
let createProposal: CreateSkillProposalUseCase;
let approveProposal: ApproveSkillProposalUseCase;
let rejectProposal: RejectSkillProposalUseCase;
let audit: FakeAudit;
let enqueued: unknown[];

class FakeAudit extends OrgAudit {
  rows: OrgAuditRow[] = [];
  async append(_orgId: string, row: OrgAuditRow): Promise<void> {
    this.rows.push(row);
  }
  async list(): Promise<OrgAuditPage> {
    return { items: this.rows, total: this.rows.length };
  }
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'org-skills-versions-'));
  layout = new HostFsLayoutAdapter({ harnesys: { home: base } } as AppConfig);
  skills = new OrgSkillsAdapter(layout);
  proposals = new SkillProposalsAdapter(layout);
  runtime = new FakePluginRuntime(layout);
  events = new FakeEvents();
  updateSkill = new UpdateOrgSkillUseCase(skills, runtime, events);
  rollbackSkill = new RollbackOrgSkillUseCase(skills, runtime, events);
  diffVersions = new DiffOrgSkillVersionsUseCase(skills);
  audit = new FakeAudit();
  enqueued = [];
  const executor: LocalExecutorPort = Object.assign(Object.create(LocalExecutorPort.prototype), {
    enqueueThreadMessage: async (_orgId: string, input: unknown) => {
      enqueued.push(input);
      return { threadSeq: 1, itemIds: ['item-1'], duplicate: false };
    },
    drainMessageQueue: async () => ({ status: 'empty' }),
  });
  createProposal = new CreateSkillProposalUseCase(skills, proposals, audit);
  approveProposal = new ApproveSkillProposalUseCase(proposals, updateSkill, audit, executor);
  rejectProposal = new RejectSkillProposalUseCase(proposals, audit, executor);
  skills.create(
    ORG,
    {
      name: 'post-writer',
      description: 'Writes posts',
      whenToUse: 'When drafting a post',
      instructions: 'Write a draft.',
    },
    { actor: ACTOR },
  );
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('org skill versions', () => {
  test('create records v1; update saves v2 with supporting files; detail exposes both', async () => {
    const initial = skills.detail(ORG, 'post-writer');
    expect(initial?.version).toBe(1);
    expect(initial?.instructions).toBe('Write a draft.');
    expect(initial?.files).toEqual([]);

    const updated = await updateSkill.execute({
      orgId: ORG,
      name: 'post-writer',
      actor: ACTOR,
      body: {
        instructions: 'Write a sharper draft.',
        files: [{ path: 'references/tone.md', content: 'Friendly tone.' }],
        note: 'sharper',
      },
    });
    expect(updated.version).toBe(2);
    const detail = skills.detail(ORG, 'post-writer');
    expect(detail?.version).toBe(2);
    expect(detail?.instructions).toBe('Write a sharper draft.');
    expect(detail?.files).toEqual([{ path: 'references/tone.md', content: 'Friendly tone.' }]);

    const versions = skills.listVersions(ORG, 'post-writer');
    expect(versions.map((entry) => entry.version)).toEqual([1, 2]);
    expect(versions[1]).toMatchObject({ source: 'manual', author: ACTOR, note: 'sharper' });

    const diff = await diffVersions.execute({
      orgId: ORG,
      name: 'post-writer',
      from: 1,
      to: 2,
    });
    expect(diff.entries.map((entry) => entry.path)).toEqual(['SKILL.md', 'references/tone.md']);
  });

  test('rollback restores an old version as a new version and keeps history', async () => {
    await updateSkill.execute({
      orgId: ORG,
      name: 'post-writer',
      actor: ACTOR,
      body: { instructions: 'Write a sharper draft.' },
    });
    const restored = await rollbackSkill.execute({
      orgId: ORG,
      name: 'post-writer',
      actor: ACTOR,
      body: { version: 1 },
    });
    expect(restored.version).toBe(3);
    expect(restored.instructions).toBe('Write a draft.');
    const versions = skills.listVersions(ORG, 'post-writer');
    expect(versions.map((entry) => entry.source)).toEqual(['create', 'manual', 'rollback']);
  });

  test('update validates through the linter and keeps the previous content', async () => {
    await expect(
      updateSkill.execute({
        orgId: ORG,
        name: 'post-writer',
        actor: ACTOR,
        body: { instructions: '' },
      }),
    ).rejects.toBeInstanceOf(SkillValidationException);
    expect(skills.detail(ORG, 'post-writer')?.instructions).toBe('Write a draft.');
  });

  test('proposal approval applies a new version and rejection leaves the skill untouched', async () => {
    const proposal = await createProposal.execute({
      orgId: ORG,
      skillName: 'post-writer',
      rationale: 'Use the tone we agreed in the thread',
      proposed: { instructions: 'Write with the agreed tone.' },
      author: 'agent:agent-1',
      authorKind: 'agent',
      threadId: 'thread-1',
    });
    expect(proposal.proposal.status).toBe('pending');
    expect(proposal.proposal.base.instructions).toBe('Write a draft.');

    const rejected = await rejectProposal.execute({
      orgId: ORG,
      id: proposal.proposal.id,
      actor: ACTOR,
      note: 'not now',
    });
    expect(rejected.proposal.status).toBe('rejected');
    expect(skills.detail(ORG, 'post-writer')?.instructions).toBe('Write a draft.');
    expect(audit.rows.some((row) => row.action === 'skill.proposal.rejected')).toBe(true);
    expect(
      enqueued.some(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          'text' in entry &&
          String((entry as { text: string }).text).includes('not now'),
      ),
    ).toBe(true);

    const second = await createProposal.execute({
      orgId: ORG,
      skillName: 'post-writer',
      rationale: 'Better instructions',
      proposed: { instructions: 'Write with the agreed tone.' },
      author: 'agent:agent-1',
      authorKind: 'agent',
    });
    const approved = await approveProposal.execute({
      orgId: ORG,
      id: second.proposal.id,
      actor: ACTOR,
    });
    expect(approved.proposal.status).toBe('approved');
    expect(approved.proposal.appliedVersion).toBe(2);
    expect(audit.rows.some((row) => row.action === 'skill.proposal.approved')).toBe(true);
    const detail = skills.detail(ORG, 'post-writer');
    expect(detail?.version).toBe(2);
    expect(detail?.instructions).toBe('Write with the agreed tone.');
    expect(skills.listVersions(ORG, 'post-writer')[1]?.source).toBe('proposal');
  });
});
