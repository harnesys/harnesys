import type {
  EvalLabCreateExperimentInput,
  EvalLabToolExperimentVariantInput,
  EvalLabToolParticipantInput,
  EvalLabToolSuiteSource,
} from '../../ports/eval-lab-tools.ts';
import type { SideEffect } from '../../ports/tools.ts';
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
  context: string,
): string | { error: string } {
  const value = requiredString(input, field);
  return value === null ? { error: `${field} is required for ${context}` } : value;
}

export function requireTwoFields(
  input: Record<string, unknown>,
  first: string,
  second: string,
  context: string,
): { first: string; second: string } | { error: string } {
  const left = requiredString(input, first);
  const right = requiredString(input, second);
  if (left === null || right === null) {
    return { error: `${first} and ${second} are required for ${context}` };
  }
  return { first: left, second: right };
}

export function evalActionSideEffect(readActions: readonly string[]): {
  sideEffect: 'write';
  sideEffectFor: (input: unknown) => SideEffect;
} {
  return {
    sideEffect: 'write',
    sideEffectFor: (input) =>
      hasAction(readActions, (input as { action?: unknown } | undefined)?.action)
        ? 'read'
        : 'write',
  };
}

export function hasAction<T extends string>(actions: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (actions as readonly string[]).includes(value);
}

export function invalidActionError(
  actions: readonly string[],
  action: unknown,
  hint: string,
): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${actions.join(', ')}. ${hint}`;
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

export const EVAL_TARGET_SCHEMA = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['agent', 'variant', 'external', 'existing', 'new'],
      description:
        'Participant targets accept agent, variant or external; promotion targets accept existing or new.',
    },
    agentId: { type: 'string', description: 'agent / existing: target agent id.' },
    variantId: { type: 'string', description: 'variant: target variant id.' },
    runnerId: {
      type: 'string',
      description: 'external: runner id from eval_runner action "list".',
    },
    model: { type: 'string', description: 'external: model id from eval_runner action "models".' },
    effort: { type: 'string', description: 'external (codex): effort option.' },
    variant: {
      type: 'string',
      description: 'external (opencode): displayed effort variant option.',
    },
    name: { type: 'string', description: 'new: name for the created agent.' },
    role: { type: 'string', description: 'new: role for the created agent.' },
    level: {
      type: 'string',
      enum: ['top', 'delegate'],
      description: 'new: agent level (default top).',
    },
    departmentId: {
      type: ['string', 'null'],
      description: 'new: owning unit id or null.',
    },
  },
  required: ['kind'],
};

export const VARIANT_SOURCE_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['agent', 'variant', 'base'] },
    agentId: { type: 'string' },
    variantId: { type: 'string' },
  },
  required: ['kind'],
};

export const EVAL_TARGET_KINDS: Record<'participant' | 'promote', readonly string[]> = {
  participant: ['agent', 'variant', 'external'],
  promote: ['existing', 'new'],
};

export function invalidTargetKindError(
  context: string,
  target: unknown,
  allowed: readonly string[],
): { error: string } | null {
  const kind =
    target !== null && typeof target === 'object' ? (target as { kind?: unknown }).kind : undefined;
  if (typeof kind === 'string' && allowed.includes(kind)) {
    return null;
  }
  const shown = JSON.stringify(kind) ?? String(kind);
  return {
    error: `target.kind ${shown} is not valid for ${context}; use one of: ${allowed.join(', ')}.`,
  };
}
