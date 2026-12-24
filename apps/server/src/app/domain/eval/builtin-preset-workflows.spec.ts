import { describe, expect, test } from 'bun:test';
import { EvalPresetKeySchema, EvalSuiteDefinitionSchema } from '@harnesys/contracts';
import { WORKFLOWS_EVAL_PRESET_DEFINITION } from './builtin-preset-workflows.ts';
import { assertEvalSuiteDefinitionValid, evalCasePromptText } from './eval-suite.ts';

const EXPECTED_TOOLS = [
  'workflow_list',
  'workflow_get',
  'workflow_create',
  'workflow_update',
  'workflow_validate',
  'workflow_publish',
  'workflow_archive',
  'workflow_run',
  'workflow_status',
  'workflow_events',
  'workflow_control',
  'workflow_step_retry',
  'workflow_templates_list',
  'workflow_template_instantiate',
  'workflow_export',
  'workflow_import',
];

describe('builtin workflows eval preset', () => {
  test('has a valid contract preset shape and key', () => {
    expect(EvalPresetKeySchema.parse(WORKFLOWS_EVAL_PRESET_DEFINITION.key)).toBe('workflows');
    const parsed = EvalSuiteDefinitionSchema.parse(WORKFLOWS_EVAL_PRESET_DEFINITION.definition);
    expect(assertEvalSuiteDefinitionValid(parsed)).toEqual(parsed);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.defaultRepeats).toBe(1);
    expect(parsed.scoring.passRule).toBe('all_required');
    expect(parsed.requirements.skills).toEqual(['workflow-authoring']);
    expect(parsed.requirements.tools).toEqual(EXPECTED_TOOLS);
  });

  test('contains 10-25 unique cases with deterministic criteria and limits', () => {
    const parsed = EvalSuiteDefinitionSchema.parse(WORKFLOWS_EVAL_PRESET_DEFINITION.definition);
    expect(parsed.cases.length).toBeGreaterThanOrEqual(10);
    expect(parsed.cases.length).toBeLessThanOrEqual(25);
    const ids = parsed.cases.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of parsed.cases) {
      expect(item.workspace).toEqual({ kind: 'none' });
      expect(evalCasePromptText(item).length).toBeGreaterThan(30);
      expect(item.criteria.length).toBeGreaterThan(0);
      expect(item.criteria.some((criterion) => criterion.kind === 'text_non_empty')).toBe(true);
      expect(item.criteria.some((criterion) => criterion.kind === 'limits')).toBe(true);
      expect(item.tags.length).toBeGreaterThan(0);
    }
  });

  test('covers authoring, validation, runs, control, retry, human and negative cases', () => {
    const parsed = EvalSuiteDefinitionSchema.parse(WORKFLOWS_EVAL_PRESET_DEFINITION.definition);
    const tags = new Set(parsed.cases.flatMap((item) => item.tags));
    for (const tag of [
      'authoring',
      'validation',
      'templates',
      'run',
      'control',
      'retry',
      'human',
      'negative',
      'transfer',
      'lifecycle',
      'decision',
    ]) {
      expect(tags.has(tag)).toBe(true);
    }
    const negative = parsed.cases.filter((item) => item.tags.includes('negative'));
    expect(negative.length).toBeGreaterThanOrEqual(6);
    const allCriteriaText = parsed.cases
      .flatMap((item) => item.criteria)
      .filter((criterion) => criterion.kind === 'text_contains')
      .map((criterion) => (criterion.kind === 'text_contains' ? criterion.value : ''))
      .join(' ');
    for (const needle of [
      'workflow_validate',
      'start_count',
      'version_not_published',
      'workflow_control',
      'pause',
      'resume',
      'stop',
      'workflow_step_retry',
      'indeterminate',
      'humanTasks',
      'approved',
      'agentMapping',
      'workflow_archive',
      'targetKind',
      'decision',
      'confidence',
      'probability',
      'legend',
      'schema_invalid',
      'decide',
      'transform',
      'foreach',
    ]) {
      expect(allCriteriaText).toContain(needle);
    }
  });
});
