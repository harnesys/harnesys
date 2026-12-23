import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type WorkflowNode, WorkflowSpecSchema } from '@harnesys/contracts';
import { preflightWorkflow, validateWorkflowSpec } from '../../application/workflows/index.ts';
import { validateWorkflowInputs } from '../../application/workflows/validate-spec.ts';

const TEMPLATES_DIR = resolve(import.meta.dir, '../../../../../apps/server/assets/workflows');

const EXPECTED_SLUGS = [
  'audit-and-verify',
  'confidence-human-escalation',
  'decision-triage-gate',
  'deep-research',
  'fix-until-check',
  'flaky-test-hunt',
  'human-approval-gate',
  'parallel-files-worktree',
  'pipeline-script-gate',
  'research-cross-check',
  'review-changes',
];

const PLACEHOLDER_AGENTS = new Set(
  Array.from({ length: 8 }, (_, index) => `11111111-1111-4111-8111-11111111110${index + 1}`),
);

interface TemplateDoc {
  name?: string;
  description?: string;
  tags?: string[];
  spec: unknown;
}

const SAMPLE_INPUTS: Record<string, Record<string, unknown>> = {
  'audit-and-verify': { target: 'src', focus: 'null/undefined bugs', concurrency: 4 },
  'confidence-human-escalation': { submission: 'Patch adds tests', minConfidence: 0.7 },
  'decision-triage-gate': { request: 'Production checkout is down' },
  'fix-until-check': { goal: 'Make tests pass', checkCommand: 'bun test', maxRounds: 3 },
  'parallel-files-worktree': {
    files: ['src/a.ts', 'src/b.ts'],
    task: 'Format and verify',
    concurrency: 2,
  },
  'review-changes': { files: ['src/a.ts'], context: 'PR review' },
  'research-cross-check': {
    question: 'Which database is used?',
    sources: ['https://example.com/a', 'https://example.com/b'],
  },
  'flaky-test-hunt': { testCommand: 'bun test', rounds: 3 },
  'deep-research': { topic: 'Runtime isolation', depth: 2, maxSubquestions: 4 },
  'human-approval-gate': { title: 'Approve release', summary: 'Ship version 1.2' },
  'pipeline-script-gate': { task: 'Fix the bug', gateCommand: 'bun test' },
};

function readTemplates(): Array<{ slug: string; doc: TemplateDoc }> {
  return readdirSync(TEMPLATES_DIR)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({
      slug: file.replace(/\.json$/, ''),
      doc: JSON.parse(readFileSync(join(TEMPLATES_DIR, file), 'utf8')) as TemplateDoc,
    }));
}

function collectAgentIds(nodes: WorkflowNode[], into: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === 'agent') {
      into.push(node.agentId);
    }
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        collectAgentIds(branch.graph.nodes, into);
      }
    } else if (node.type === 'foreach' || node.type === 'loop') {
      collectAgentIds(node.body.nodes, into);
    }
  }
  return into;
}

describe('bundled workflow templates', () => {
  test('ships exactly the expected lowercase slug JSON files', () => {
    const templates = readTemplates();
    expect(templates.map((entry) => entry.slug)).toEqual(EXPECTED_SLUGS);
    for (const { slug, doc } of templates) {
      expect(slug).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(Object.keys(doc).sort()).toEqual(['description', 'name', 'spec', 'tags']);
      expect(typeof doc.name).toBe('string');
      expect((doc.name ?? '').length).toBeGreaterThan(0);
      expect(typeof doc.description).toBe('string');
      expect((doc.description ?? '').length).toBeGreaterThan(0);
      expect(Array.isArray(doc.tags)).toBe(true);
      expect((doc.tags ?? []).length).toBeGreaterThan(0);
    }
  });

  test('every spec parses with the contract and passes CORE validation', () => {
    for (const { slug, doc } of readTemplates()) {
      const parsed = WorkflowSpecSchema.safeParse(doc.spec);
      expect(parsed.success).toBe(true);
      if (!parsed.success) {
        continue;
      }
      const result = validateWorkflowSpec(doc.spec);
      expect({ slug, valid: result.valid, issues: result.issues }).toEqual({
        slug,
        valid: true,
        issues: [],
      });
      const inputs = SAMPLE_INPUTS[slug] ?? {};
      const inputCheck = validateWorkflowInputs(parsed.data, inputs);
      expect({ slug, ok: inputCheck.ok, errors: inputCheck.errors }).toEqual({
        slug,
        ok: true,
        errors: [],
      });
      const preflight = preflightWorkflow(parsed.data, inputs);
      const errors = preflight.warnings.filter((warning) => warning.severity === 'error');
      expect({ slug, errors }).toEqual({ slug, errors: [] });
    }
  });

  test('agent placeholders use the documented mapping and worktree template isolates items', () => {
    const templates = readTemplates();
    for (const { slug, doc } of templates) {
      const parsed = WorkflowSpecSchema.parse(doc.spec);
      const agentIds = collectAgentIds(parsed.graph.nodes);
      for (const agentId of agentIds) {
        expect({ slug, agentId, known: PLACEHOLDER_AGENTS.has(agentId) }).toEqual({
          slug,
          agentId,
          known: true,
        });
      }
      if (slug === 'human-approval-gate' || slug === 'confidence-human-escalation') {
        expect(agentIds).toEqual([]);
      } else {
        expect(agentIds.length).toBeGreaterThan(0);
      }
    }
    const worktree = templates.find((entry) => entry.slug === 'parallel-files-worktree');
    const spec = WorkflowSpecSchema.parse(worktree?.doc.spec);
    const fan = spec.graph.nodes.find((node) => node.type === 'foreach');
    expect(fan?.type === 'foreach' && fan.workspace).toEqual({ kind: 'worktree-per-item' });
    expect(fan?.type === 'foreach' && fan.concurrency).toBe('inputs.concurrency');
    expect(fan?.type === 'foreach' && fan.maxItems).toBe(400);
    const human = templates.find((entry) => entry.slug === 'human-approval-gate');
    const humanSpec = WorkflowSpecSchema.parse(human?.doc.spec);
    expect(humanSpec.graph.nodes.some((node) => node.type === 'human')).toBe(true);
  });

  test('templates read loop results through the loop output contract', () => {
    const collectLoopIds = (nodes: WorkflowNode[]): string[] =>
      nodes.flatMap((node) => {
        if (node.type === 'loop') {
          return [node.id, ...collectLoopIds(node.body.nodes)];
        }
        if (node.type === 'foreach') {
          return collectLoopIds(node.body.nodes);
        }
        if (node.type === 'parallel') {
          return node.branches.flatMap((branch) => collectLoopIds(branch.graph.nodes));
        }
        return [];
      });
    for (const { slug, doc } of readTemplates()) {
      const parsed = WorkflowSpecSchema.parse(doc.spec);
      const serialized = JSON.stringify(parsed);
      for (const loopId of collectLoopIds(parsed.graph.nodes)) {
        const escaped = loopId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(`steps\\.${escaped}\\.output\\.([A-Za-z0-9_]+)`, 'g');
        const fields = Array.from(serialized.matchAll(pattern), (match) => match[1] ?? '');
        const invalid = fields.filter((field) => field !== 'iterations' && field !== 'exhausted');
        expect({ slug, loopId, invalid }).toEqual({ slug, loopId, invalid: [] });
      }
    }
  });

  test('decision templates branch on decision answers/confidence and escalate low confidence to a human', () => {
    const triage = readTemplates().find((entry) => entry.slug === 'decision-triage-gate');
    const triageSpec = WorkflowSpecSchema.parse(triage?.doc.spec);
    const triageDecision = triageSpec.graph.nodes.find((node) => node.type === 'decision');
    expect(triageDecision?.type).toBe('decision');
    if (triageDecision?.type === 'decision') {
      expect(Object.keys(triageDecision.questions).length).toBeGreaterThanOrEqual(3);
      expect(triageDecision.questions.route?.type).toBe('choice');
      expect(triageDecision.questions.needs_review?.type).toBe('boolean');
      expect(triageDecision.questions.risk?.type).toBe('score');
    }
    const triageBranch = triageSpec.graph.nodes.find((node) => node.type === 'branch');
    expect(
      triageBranch?.type === 'branch' &&
        triageBranch.cases.some((entry) => entry.when.includes('confidence.route')),
    ).toBe(true);

    const escalation = readTemplates().find(
      (entry) => entry.slug === 'confidence-human-escalation',
    );
    const escalationSpec = WorkflowSpecSchema.parse(escalation?.doc.spec);
    const judge = escalationSpec.graph.nodes.find((node) => node.type === 'decision');
    expect(judge?.type === 'decision' && judge.questions.approve?.type).toBe('boolean');
    expect(judge?.type === 'decision' && judge.questions.quality?.type).toBe('score');
    const review = escalationSpec.graph.nodes.find((node) => node.type === 'human');
    expect(review?.type === 'human' && review.kind).toBe('question');
    const gate = escalationSpec.graph.nodes.find((node) => node.type === 'branch');
    expect(
      gate?.type === 'branch' &&
        gate.cases.every((entry) => entry.when.includes('steps.judge.output.confidence')),
    ).toBe(true);
  });
});
