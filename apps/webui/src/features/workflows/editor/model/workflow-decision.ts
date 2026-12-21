import {
  DecisionImageSchema,
  type DecisionModelRef,
  type DecisionState,
  DecisionStateObjectSchema,
  WORKFLOW_DECISION_MAX_IMAGES,
  WORKFLOW_DECISION_MAX_STATE_TEXT_LENGTH,
} from '@harnesys/contracts';
import type { ProviderPublic } from '@harnesys/studio-shared';

export {
  addDecisionChoiceOption,
  addDecisionScoreLevel,
  moveDecisionScoreLevel,
  removeDecisionChoiceOption,
  removeDecisionScoreLevel,
  renameDecisionChoiceOption,
  updateDecisionBooleanCriterion,
  updateDecisionChoiceCriterion,
  updateDecisionScoreLevel,
} from './workflow-decision-criteria';
export {
  addDecisionQuestion,
  changeDecisionQuestionType,
  convertDecisionQuestion,
  DECISION_QUESTION_TYPES,
  type DecisionQuestionsResult,
  type DecisionQuestionType,
  decisionHasBoxQuestion,
  decisionInstructionsError,
  decisionOptionKeyError,
  decisionQuestionIdError,
  defaultDecisionQuestion,
  nextDecisionChoiceOptionKey,
  nextDecisionQuestionId,
  removeDecisionQuestion,
  renameDecisionQuestion,
  updateDecisionQuestion,
  updateDecisionQuestionInstructions,
  withDecisionQuestions,
} from './workflow-decision-questions';

export const ORG_DECISION_MODEL_VALUE = 'org-default';

export interface DecisionModelOption {
  value: string;
  label: string;
  provider: string;
  model: string;
  enabled: boolean;
}

export function decisionModelOptions(providers: readonly ProviderPublic[]): DecisionModelOption[] {
  return providers.flatMap((provider) =>
    provider.models
      .filter((model) => model.kind === 'decision')
      .map((model) => ({
        value: decisionModelOptionValue({ provider: provider.name, model: model.name }),
        label: `${provider.name} / ${model.name}`,
        provider: provider.name,
        model: model.name,
        enabled: provider.enabled,
      })),
  );
}

export function decisionModelOptionValue(model: DecisionModelRef): string {
  return JSON.stringify({ provider: model.provider, model: model.model });
}

export function parseDecisionModelOptionValue(value: string): DecisionModelRef | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const provider = (parsed as { provider?: unknown }).provider;
  const model = (parsed as { model?: unknown }).model;
  if (typeof provider !== 'string' || provider.trim().length === 0) {
    return null;
  }
  if (typeof model !== 'string' || model.trim().length === 0) {
    return null;
  }
  return { provider: provider.trim(), model: model.trim() };
}

export function decisionModelLabel(model: DecisionModelRef): string {
  return `${model.provider} / ${model.model}`;
}

export function decisionStateMode(state: DecisionState): 'text' | 'json' {
  return typeof state === 'string' ? 'text' : 'json';
}

export function decisionStateTextError(value: string): string | null {
  if (value.trim().length === 0) {
    return 'State is required.';
  }
  if (value.trim().length > WORKFLOW_DECISION_MAX_STATE_TEXT_LENGTH) {
    return `State must be at most ${WORKFLOW_DECISION_MAX_STATE_TEXT_LENGTH} characters.`;
  }
  return null;
}

export type DecisionStateJsonResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: string };

export function parseDecisionStateJson(text: string): DecisionStateJsonResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? `Invalid JSON: ${error.message}` : 'Invalid JSON.',
    };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'State must be a JSON object.' };
  }
  if (Object.keys(parsed).length === 0) {
    return { ok: false, error: 'State object must contain at least one key.' };
  }
  const result = DecisionStateObjectSchema.safeParse(parsed);
  if (!result.success) {
    return {
      ok: false,
      error: result.error.issues[0]?.message ?? 'Invalid state object.',
    };
  }
  return { ok: true, value: result.data };
}

export function decisionImageError(value: string): string | null {
  if (value.trim().length === 0) {
    return 'Image is required.';
  }
  const result = DecisionImageSchema.safeParse(value);
  if (result.success) {
    return null;
  }
  return (
    result.error.issues[0]?.message ??
    'Images must be base64 PNG/JPEG data URLs or templates that render to one.'
  );
}

export function addDecisionImage(images: readonly string[] | undefined): string[] {
  const current = images ?? [];
  if (current.length >= WORKFLOW_DECISION_MAX_IMAGES) {
    return [...current];
  }
  return [...current, '{{ inputs.image }}'];
}

export function removeDecisionImage(
  images: readonly string[] | undefined,
  index: number,
): string[] {
  const current = images ?? [];
  if (index < 0 || index >= current.length) {
    return [...current];
  }
  return current.filter((_, cursor) => cursor !== index);
}

export function updateDecisionImageAt(
  images: readonly string[] | undefined,
  index: number,
  value: string,
): string[] {
  const current = images ?? [];
  if (index < 0 || index >= current.length) {
    return [...current];
  }
  return current.map((entry, cursor) => (cursor === index ? value : entry));
}
