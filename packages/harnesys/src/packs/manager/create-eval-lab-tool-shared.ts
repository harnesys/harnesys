import type {
  EvalLabCreateExperimentInput,
  EvalLabToolExperimentVariantInput,
  EvalLabToolParticipantInput,
  EvalLabToolSuiteSource,
} from '../../ports/eval-lab-tools.ts';
import { EVAL_LAB_TOOL_DESCRIPTIONS } from './eval-lab-tool-descriptions.ts';

const DESCRIPTION_BY_NAME = new Map<string, string>(
  EVAL_LAB_TOOL_DESCRIPTIONS.map((entry) => [entry.name, entry.description] as const),
);

export function descriptionOf(name: string): string {
  return DESCRIPTION_BY_NAME.get(name) ?? name;
}

export function experimentRequestOf(
  input: Partial<EvalLabCreateExperimentInput>,
): EvalLabCreateExperimentInput | null {
  if (typeof input.title !== 'string' || input.suite === undefined) {
    return null;
  }
  const variants = Array.isArray(input.variants)
    ? (input.variants as EvalLabToolExperimentVariantInput[])
    : [];
  const participants = Array.isArray(input.participants)
    ? (input.participants as EvalLabToolParticipantInput[])
    : [];
  if (variants.length === 0 && participants.length === 0) {
    return null;
  }
  const request: EvalLabCreateExperimentInput = {
    title: input.title,
    suite: input.suite as EvalLabToolSuiteSource,
    ...(variants.length === 0 ? {} : { variants }),
    ...(participants.length === 0 ? {} : { participants }),
  };
  if (input.repeatCount !== undefined) {
    request.repeatCount = input.repeatCount;
  }
  if (input.options !== undefined) {
    request.options = input.options;
  }
  if (input.budget !== undefined) {
    request.budget = input.budget;
  }
  if (input.iterationOfBenchId !== undefined) {
    request.iterationOfBenchId = input.iterationOfBenchId;
  }
  if (input.start !== undefined) {
    request.start = input.start;
  }
  return request;
}

export function requiredString(input: Record<string, unknown>, field: string): string | null {
  const value = input[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null;
  }
  return value;
}

export function requireField(
  input: Record<string, unknown>,
  field: string,
  toolName: string,
): string | { error: string } {
  const value = requiredString(input, field);
  return value === null ? { error: `${field} is required for ${toolName}` } : value;
}

export function requireTwoFields(
  input: Record<string, unknown>,
  first: string,
  second: string,
  toolName: string,
): { first: string; second: string } | { error: string } {
  const left = requiredString(input, first);
  const right = requiredString(input, second);
  if (left === null || right === null) {
    return { error: `${first} and ${second} are required for ${toolName}` };
  }
  return { first: left, second: right };
}

export const PARTICIPANT_TARGET_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['agent', 'variant', 'external'] },
    agentId: { type: 'string' },
    variantId: { type: 'string' },
    runnerId: { type: 'string' },
    model: { type: 'string' },
    effort: { type: 'string' },
    variant: { type: 'string' },
  },
  required: ['kind'],
};
