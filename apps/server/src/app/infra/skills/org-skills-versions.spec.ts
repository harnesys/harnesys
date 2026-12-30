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
import { SkillValidationException } from '../../domain/skills/skills.error.ts';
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
  createProposal = new CreateSkillProposalUseCase(skills, proposals);
  approveProposal = new ApproveSkillProposalUseCase(proposals, updateSkill);
  rejectProposal = new RejectSkillProposalUseCase(proposals);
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
    const detail = skills.detail(ORG, 'post-writer');
    expect(detail?.version).toBe(2);
    expect(detail?.instructions).toBe('Write with the agreed tone.');
    expect(skills.listVersions(ORG, 'post-writer')[1]?.source).toBe('proposal');
  });
});
