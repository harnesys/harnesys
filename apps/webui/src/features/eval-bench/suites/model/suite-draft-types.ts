import type { EvalGraderKind } from '@harnesys/contracts';

export type EditableCriterionKind =
  | 'text_non_empty'
  | 'text_contains'
  | 'text_not_contains'
  | 'text_equals'
  | 'final_json'
  | 'file_exists'
  | 'file_contains'
  | 'file_sha256'
  | 'file_changed'
  | 'command'
  | 'limits'
  | 'judge'
  | 'memory_has'
  | 'memory_absent'
  | 'memory_count';

export type EditableWorkspaceKind = 'none' | 'fixture' | 'workspaceRef';

export type EditablePassRule = 'all_required' | 'weighted_threshold';

export type EditablePromptMode = 'single' | 'turns';

export type EditableMemoryIsolation = '' | 'shared' | 'ephemeral';

export type EditableMemoryScope = '' | 'session' | 'long';

export type EditableMemoryCountOp = 'eq' | 'gte' | 'lte';

export interface EditableFixtureFile {
  key: string;
  path: string;
  content: string;
  executable: boolean;
}

export interface EditableTurn {
  key: string;
  role: 'user';
  text: string;
}

export interface EditableCaseLimits {
  maxWallTimeMs: string;
  maxSteps: string;
  maxCostUsd: string;
}

export interface EditableCriterion {
  key: string;
  id: string;
  kind: EditableCriterionKind;
  weight: string;
  required: boolean;
  afterTurn: string;
  value: string;
  caseSensitive: boolean;
  trim: boolean;
  path: string;
  sha256: string;
  jsonSchema: string;
  argv: string[];
  timeoutMs: string;
  cwd: string;
  maxSteps: string;
  maxToolErrors: string;
  maxWallTimeMs: string;
  maxInputTokens: string;
  maxOutputTokens: string;
  maxCostUsd: string;
  rubric: string;
  minScore: string;
  memoryKey: string;
  memoryTextContains: string;
  memoryScope: EditableMemoryScope;
  memoryAtLeast: string;
  memoryOp: EditableMemoryCountOp;
  memoryCountValue: string;
}

export interface EditableCase {
  key: string;
  id: string;
  title: string;
  promptMode: EditablePromptMode;
  prompt: string;
  turns: EditableTurn[];
  memory: EditableMemoryIsolation;
  workspaceKind: EditableWorkspaceKind;
  fixtureFiles: EditableFixtureFile[];
  workspaceRefJson: string;
  limits: EditableCaseLimits;
  criteria: EditableCriterion[];
  tags: string;
}

export interface EditableScoring {
  passRule: EditablePassRule;
  passThreshold: string;
  precedence: EvalGraderKind[];
  judgeProviderId: string;
  judgeModelId: string;
}

export interface EditableRequirements {
  tools: string;
  skills: string;
  runnerIds: string;
  workspace: boolean;
}

export interface EditableSuiteDraft {
  name: string;
  description: string;
  tags: string;
  defaultRepeats: string;
  memory: EditableMemoryIsolation;
  scoring: EditableScoring;
  requirements: EditableRequirements;
  cases: EditableCase[];
}
