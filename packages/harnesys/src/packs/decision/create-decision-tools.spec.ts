import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { DecisionResult } from '../../domain/decision.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { DecisionEvaluationRequest } from '../../ports/decision-evaluation.ts';
import { DecisionEvaluationPort } from '../../ports/decision-evaluation.ts';
import { createDecisionTools } from './create-decision-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const ctx = { cwd: '/data/thread', paths: { allow: [], threadDir: '/data/thread' } };

class FakeDecisionPort extends DecisionEvaluationPort {
  requests: DecisionEvaluationRequest[] = [];
  result: DecisionResult = {
    answers: {},
    confidence: {},
    legend: {},
    usage: {},
    warnings: [],
  };

  evaluate(_scope: CapabilityScope, request: DecisionEvaluationRequest): Promise<DecisionResult> {
    this.requests.push(request);
    return Promise.resolve(this.result);
  }
}

function decisionTool(port: DecisionEvaluationPort) {
  return createDecisionTools({ decision: port, resolveScope: () => scope })[0];
}

function filePartsOf(state: unknown): unknown[] {
  return Array.isArray(state) ? state : [];
}

describe('decide tool', () => {
  test('exposes the decision protocol in its name and description', () => {
    const def = decisionTool(new FakeDecisionPort());
    expect(def?.name).toBe('decide');
    expect(def?.description).toContain('calibrated probabilities');
    expect(def?.description).toContain('declines to answer');
    expect(def?.description).toContain('16 questions');
    expect(def?.description).toContain('exactly one image');
  });

  test('schema accepts boolean, choice, score, and box questions', () => {
    const def = decisionTool(new FakeDecisionPort());
    const input = {
      state: 'a support ticket',
      questions: {
        refund: { type: 'boolean', instructions: 'Requests a refund?', criteria: { true: 'yes' } },
        team: { type: 'choice', instructions: 'Which team?', criteria: { billing: 'payments' } },
        severity: { type: 'score', instructions: 'How severe?', criteria: ['low', 'high'] },
        damage: { type: 'box', instructions: 'Locate the damage' },
      },
    };
    expect(def === undefined ? 'missing' : validateToolInput(def.input, input)).toEqual({
      ok: true,
    });
  });

  test('an image data URL becomes a file part with its media type', async () => {
    const port = new FakeDecisionPort();
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const result = (await decisionTool(port)?.execute(
      {
        state: 'package photo',
        questions: { damaged: { type: 'boolean', instructions: 'Damaged?' } },
        images: [dataUrl],
      },
      ctx,
    )) as { error?: string };
    expect(result.error).toBeUndefined();
    const parts = filePartsOf(port.requests[0]?.state ?? []);
    expect(parts[1]).toEqual({ type: 'file', mediaType: 'image/png', data: dataUrl });
  });

  test('the pack model selection is forwarded and paths are rejected', async () => {
    const port = new FakeDecisionPort();
    const def = createDecisionTools({
      decision: port,
      resolveScope: () => scope,
      modelSelection: { provider: 'openrouter', model: 'decider' },
    })[0];
    const withPath = (await def?.execute(
      {
        state: 'photo',
        questions: { subject: { type: 'box', instructions: 'Crop the subject' } },
        images: ['/data/thread/attachments/shot.jpeg'],
      },
      ctx,
    )) as { error?: string };
    expect(withPath.error).toContain('base64 data URL');
    const result = (await def?.execute(
      {
        state: 'photo',
        questions: { subject: { type: 'box', instructions: 'Crop the subject' } },
        images: ['data:image/jpeg;base64,aGVsbG8='],
      },
      ctx,
    )) as { error?: string };
    expect(result.error).toBeUndefined();
    const request = port.requests[0];
    expect(request?.provider).toBe('openrouter');
    expect(request?.model).toBe('decider');
    expect(filePartsOf(request?.state ?? [])[1]).toEqual({
      type: 'file',
      mediaType: 'image/jpeg',
      data: 'data:image/jpeg;base64,aGVsbG8=',
    });
  });

  test('answers, confidence, and provider warnings reach the agent', async () => {
    const port = new FakeDecisionPort();
    port.result = {
      answers: { kept: { type: 'boolean', probability: 0.9 } },
      confidence: { kept: 0.95 },
      legend: {},
      usage: { totalTokens: 12 },
      warnings: ['unsupported: maxOutputTokens'],
    };
    const result = (await decisionTool(port)?.execute(
      {
        state: 'candidates',
        questions: { kept: { type: 'boolean', instructions: 'Keep?' } },
      },
      ctx,
    )) as {
      answers: Record<string, unknown>;
      confidence: Record<string, number>;
      warnings?: string[];
    };
    expect(result.answers.kept).toEqual({ type: 'boolean', probability: 0.9 });
    expect(result.confidence.kept).toBe(0.95);
    expect(result.warnings).toEqual(['unsupported: maxOutputTokens']);
  });

  test('a non PNG/JPEG image media type is rejected before the model call', async () => {
    const port = new FakeDecisionPort();
    const result = (await decisionTool(port)?.execute(
      {
        state: 'photo',
        questions: { damaged: { type: 'boolean', instructions: 'Damaged?' } },
        images: ['data:image/gif;base64,R0lGODlhAQABAAAAACw='],
      },
      ctx,
    )) as { error?: string };
    expect(result.error).toContain('unsupported image media type');
    expect(port.requests).toHaveLength(0);
  });

  test('a box question without exactly one image is rejected', async () => {
    const port = new FakeDecisionPort();
    const result = (await decisionTool(port)?.execute(
      {
        state: 'photo',
        questions: { subject: { type: 'box', instructions: 'Crop the subject' } },
      },
      ctx,
    )) as { error?: string };
    expect(result.error).toContain('exactly one image');
  });
});
