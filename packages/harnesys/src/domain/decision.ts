import type { Experimental_DecisionQuestion, Experimental_DecisionState } from 'ai';

export const DECISION_QUESTION_TYPES = ['boolean', 'choice', 'score', 'box'] as const;
export type DecisionQuestionType = (typeof DECISION_QUESTION_TYPES)[number];

export type DecisionQuestion = Experimental_DecisionQuestion;
export type DecisionState = Experimental_DecisionState;

export interface DecisionBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export type DecisionAnswer =
  | { type: 'boolean'; probability: number }
  | { type: 'choice'; choice: string; probabilities?: Record<string, number> }
  | {
      type: 'score';
      score: number;
      probabilities?: Record<string, number>;
      legend?: Record<string, string>;
    }
  | { type: 'box'; box: DecisionBox };

export interface DecisionUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cost?: number;
}

export interface DecisionResult {
  answers: Record<string, DecisionAnswer>;
  confidence: Record<string, number>;
  legend: Record<string, Record<string, string>>;
  usage: DecisionUsage;
  modelId?: string;
  warnings: string[];
}

export interface DecisionRequest {
  state: DecisionState;
  questions: Record<string, DecisionQuestion>;
}

export class DecisionUnsupportedError extends Error {
  readonly code = 'decision_unsupported';

  constructor(driver: string) {
    super(`driver ${driver} does not provide decision models`);
  }
}

export class DecisionStateUnsupportedError extends Error {
  readonly code = 'decision_state_unsupported';

  constructor(driver: string, mediaType: string) {
    super(`driver ${driver} decision models cannot read ${mediaType} state parts`);
  }
}

export const DECISION_IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg'] as const;
export type DecisionImageMediaType = (typeof DECISION_IMAGE_MEDIA_TYPES)[number];

export class DecisionEndpointError extends Error {
  readonly code = 'decision_endpoint_unconfigured';

  constructor(driver: string) {
    super(
      `driver ${driver} decision models need the workspace API URL in the provider apiUrl field, for example https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`,
    );
  }
}
