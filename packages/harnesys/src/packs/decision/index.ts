import { definePack } from '../../domain/pack.ts';
import type { DecisionEvaluationPort } from '../../ports/decision-evaluation.ts';
import type { DecisionModelSelection } from './create-decision-tools.ts';
import { createDecisionTools, DECIDE_TOOL_DESCRIPTION } from './create-decision-tools.ts';

export interface DecisionCapabilityPorts {
  decision: DecisionEvaluationPort;
}

export const decisionCapability = definePack<DecisionCapabilityPorts, Record<string, unknown>>({
  name: 'decision',
  version: '1.0.0',
  description: 'Decision models: decide',
  icon: 'scale',
  specSchema: {
    type: 'object',
    properties: {
      provider: { type: 'string' },
      model: { type: 'string' },
    },
  },
  meta: {
    tools: [{ name: 'decide', description: DECIDE_TOOL_DESCRIPTION }],
    skills: [],
    hasSettings: true,
  },
  create: (ctx) => ({
    tools: createDecisionTools({
      decision: ctx.ports.decision,
      resolveScope: () => ctx.scope,
      modelSelection: modelSelectionOf(ctx.spec),
    }),
  }),
});

function modelSelectionOf(spec: Record<string, unknown>): DecisionModelSelection {
  const provider = spec.provider;
  const model = spec.model;
  return typeof provider === 'string' &&
    provider !== '' &&
    typeof model === 'string' &&
    model !== ''
    ? { provider, model }
    : {};
}
