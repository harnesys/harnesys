import type { JSONValue } from 'ai';
import { DECISIONS_MAX_QUESTIONS_PER_REQUEST } from '../../constants.ts';
import {
  DECISION_IMAGE_MEDIA_TYPES,
  DECISION_QUESTION_TYPES,
  type DecisionAnswer,
  type DecisionQuestion,
  type DecisionQuestionType,
  type DecisionResult,
  type DecisionState,
  type DecisionUsage,
} from '../../domain/decision.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  DecisionEvaluationPort,
  DecisionEvaluationRequest,
} from '../../ports/decision-evaluation.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

export type DecisionModelSelection = Pick<DecisionEvaluationRequest, 'provider' | 'model'>;

export interface CreateDecisionToolsParams {
  decision: DecisionEvaluationPort;
  resolveScope: () => CapabilityScope;
  modelSelection?: DecisionModelSelection;
}

export const DECIDE_TOOL_DESCRIPTION =
  'Estimate calibrated probabilities for questions about one shared state with a decision model. This returns probabilities, not generated text: `boolean` gives P(true); `choice` gives the winning key plus the full probability map; `score` gives the expected level index plus the distribution; `box` gives normalized top/bottom/left/right fractions and requires exactly one image (only models that support box questions; the OpenRouter provider currently rejects them). A model that declines to answer fails the whole call and the tool returns an error, never a verdict. Images are base64 data URLs. At most 16 questions per request, so split larger sets across calls.';

interface ParsedDecisionInput {
  state: DecisionState;
  questions: Record<string, DecisionQuestion>;
  selection: DecisionModelSelection;
}

interface DecisionToolResult {
  answers: Record<string, DecisionAnswer>;
  confidence: Record<string, number>;
  usage: DecisionUsage;
  warnings?: string[];
}

async function runGuard<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isQuestionType(value: unknown): value is DecisionQuestionType {
  return (DECISION_QUESTION_TYPES as readonly unknown[]).includes(value);
}

function instructionsOf(id: string, raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error(`questions.${id}.instructions is required`);
  }
  return raw;
}

function choiceCriteriaOf(id: string, raw: unknown): Record<string, string | null> {
  if (!isRecord(raw) || Object.keys(raw).length === 0) {
    throw new Error(`questions.${id}.criteria must be a non-empty object of option -> description`);
  }
  const criteria: Record<string, string | null> = {};
  for (const [option, description] of Object.entries(raw)) {
    if (typeof description !== 'string' || description.trim() === '') {
      throw new Error(`questions.${id}.criteria.${option} must be a non-empty description`);
    }
    criteria[option] = description;
  }
  return criteria;
}

function scoreCriteriaOf(id: string, raw: unknown): (string | null)[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(
      `questions.${id}.criteria must be a non-empty ordered array of level descriptions`,
    );
  }
  return raw.map((level, index) => {
    if (typeof level !== 'string' || level.trim() === '') {
      throw new Error(`questions.${id}.criteria.${index} must be a non-empty level description`);
    }
    return level;
  });
}

interface BooleanCriteria {
  true?: string | null;
  false?: string | null;
}

function booleanCriteriaOf(id: string, raw: unknown): BooleanCriteria {
  if (!isRecord(raw)) {
    throw new Error(`questions.${id}.criteria must be an object with optional true and false`);
  }
  const criteria: BooleanCriteria = {};
  for (const key of ['true', 'false'] as const) {
    const description = raw[key];
    if (description === undefined || description === null) {
      criteria[key] = null;
      continue;
    }
    if (typeof description !== 'string') {
      throw new Error(`questions.${id}.criteria.${key} must be a string`);
    }
    criteria[key] = description;
  }
  return criteria;
}

function questionOf(id: string, raw: unknown): DecisionQuestion {
  if (!isRecord(raw)) {
    throw new Error(`questions.${id} must be an object`);
  }
  const type = raw.type;
  if (!isQuestionType(type)) {
    throw new Error(`questions.${id}.type must be one of ${DECISION_QUESTION_TYPES.join(' | ')}`);
  }
  const instructions = instructionsOf(id, raw.instructions);
  if (type === 'choice') {
    return { type, instructions, criteria: choiceCriteriaOf(id, raw.criteria) };
  }
  if (type === 'score') {
    return { type, instructions, criteria: scoreCriteriaOf(id, raw.criteria) };
  }
  if (type === 'boolean') {
    return {
      type,
      instructions,
      ...(raw.criteria === undefined ? {} : { criteria: booleanCriteriaOf(id, raw.criteria) }),
    };
  }
  return { type, instructions };
}

function imageMediaTypeOf(entry: string): string {
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(entry);
  const mediaType = match?.[1]?.toLowerCase();
  if (mediaType === undefined) {
    throw new Error(
      `images entry must be a base64 data URL (data:image/...;base64,...): ${entry.slice(0, 32)}`,
    );
  }
  if (!(DECISION_IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
    throw new Error(
      `unsupported image media type ${mediaType}: use ${DECISION_IMAGE_MEDIA_TYPES.join(' or ')}`,
    );
  }
  return mediaType;
}

function imagePartOf(entry: string) {
  return { type: 'file' as const, mediaType: imageMediaTypeOf(entry), data: entry };
}

function stateOf(raw: unknown, images: readonly string[]): DecisionState {
  if (typeof raw === 'string') {
    return [{ type: 'text' as const, text: raw }, ...images.map(imagePartOf)];
  }
  if (isRecord(raw)) {
    return [{ type: 'json' as const, value: raw as JSONValue }, ...images.map(imagePartOf)];
  }
  throw new Error('state is required: pass a string or a JSON object to judge');
}

function imagesOf(raw: unknown): string[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw) || !raw.every((entry) => typeof entry === 'string')) {
    throw new Error('images must be an array of base64 image data URLs');
  }
  return raw;
}

function questionsOf(raw: unknown): Record<string, DecisionQuestion> {
  if (!isRecord(raw) || Object.keys(raw).length === 0) {
    throw new Error('questions is required: pass a non-empty object of named questions');
  }
  const ids = Object.keys(raw);
  if (ids.length > DECISIONS_MAX_QUESTIONS_PER_REQUEST) {
    throw new Error(
      `at most ${DECISIONS_MAX_QUESTIONS_PER_REQUEST} questions per request: split the set into several decide calls`,
    );
  }
  const questions: Record<string, DecisionQuestion> = {};
  for (const id of ids) {
    questions[id] = questionOf(id, raw[id]);
  }
  return questions;
}

function selectionOf(selection: DecisionModelSelection | undefined): DecisionModelSelection {
  const { provider, model } = selection ?? {};
  return typeof provider === 'string' &&
    provider !== '' &&
    typeof model === 'string' &&
    model !== ''
    ? { provider, model }
    : {};
}

function parseSelection(input: Record<string, unknown>): DecisionModelSelection {
  const provider = input.provider;
  const model = input.model;
  if (provider !== undefined && (typeof provider !== 'string' || provider === '')) {
    throw new Error('provider must be a non-empty string');
  }
  if (model !== undefined && (typeof model !== 'string' || model === '')) {
    throw new Error('model must be a non-empty string');
  }
  if ((provider === undefined) !== (model === undefined)) {
    throw new Error('provider and model must be provided together');
  }
  return selectionOf({ provider, model });
}

function parseInput(input: unknown): ParsedDecisionInput {
  if (!isRecord(input)) {
    throw new Error('input must be an object');
  }
  const images = imagesOf(input.images);
  const questions = questionsOf(input.questions);
  const hasBox = Object.values(questions).some((question) => question.type === 'box');
  if (hasBox && images.length !== 1) {
    throw new Error('box questions need exactly one image: pass one entry in images');
  }
  return { state: stateOf(input.state, images), questions, selection: parseSelection(input) };
}

function compactResultOf(result: DecisionResult): DecisionToolResult {
  return {
    answers: result.answers,
    confidence: result.confidence,
    usage: result.usage,
    ...(result.warnings.length === 0 ? {} : { warnings: result.warnings }),
  };
}

export function createDecisionTools(deps: CreateDecisionToolsParams): ToolDefinition[] {
  return [
    tool('decide', {
      group: 'decision',
      description: DECIDE_TOOL_DESCRIPTION,
      sideEffect: 'read',
      input: {
        type: 'object',
        additionalProperties: false,
        properties: {
          state: {
            oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true }],
            description:
              'Content to judge: plain text, or a JSON object serialized as structured state',
          },
          questions: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              additionalProperties: false,
              properties: {
                type: { type: 'string', enum: [...DECISION_QUESTION_TYPES] },
                instructions: {
                  type: 'string',
                  description: 'What to judge about the state for this question',
                },
                criteria: {
                  oneOf: [
                    { type: 'object', additionalProperties: { type: ['string', 'null'] } },
                    { type: 'array', items: { type: ['string', 'null'] } },
                  ],
                  description:
                    'choice: option -> description; score: ordered level descriptions; boolean: { "true": description, "false": description }',
                },
              },
              required: ['type', 'instructions'],
            },
            description:
              'Named questions, at most 16 per request; each question id becomes a key in answers',
          },
          images: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Optional images for multimodal and box questions: base64 data URLs (data:image/png or data:image/jpeg)',
          },
          provider: { type: 'string', description: 'Optional provider name; requires model' },
          model: { type: 'string', description: 'Optional decision model name; requires provider' },
        },
        required: ['state', 'questions'],
      },
      execute: (input) =>
        runGuard(async () => {
          const parsed = parseInput(input);
          const selection =
            Object.keys(parsed.selection).length > 0
              ? parsed.selection
              : selectionOf(deps.modelSelection);
          const result = await deps.decision.evaluate(deps.resolveScope(), {
            state: parsed.state,
            questions: parsed.questions,
            ...selection,
          });
          return compactResultOf(result);
        }),
    }),
  ];
}
