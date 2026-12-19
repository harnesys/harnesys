import {
  EVAL_MAX_REPEATS,
  EVAL_MAX_TITLE_CHARS,
  type EvalExperimentSuiteSource,
  type EvalSuiteDefinition,
} from '@harnesys/contracts';

export function preferredSuiteChoice(searchParams: URLSearchParams): string {
  const preset = searchParams.get('preset')?.trim();
  if (preset) {
    return `preset:${preset}`;
  }
  const suite = searchParams.get('suite')?.trim();
  if (suite) {
    return `suite:${suite}`;
  }
  return 'none';
}

export function validateNewEvalDraft(input: {
  title: string;
  prompt: string;
  suiteChoice: string;
  previewDefinition: EvalSuiteDefinition | null;
  suiteSource: EvalExperimentSuiteSource | null;
  suiteDetailError: boolean;
  hasCommands: boolean;
  commandsConfirmed: boolean;
  repeatCount: string;
}): string | null {
  const trimmedTitle = input.title.trim();
  if (trimmedTitle.length === 0) {
    return 'Title is required';
  }
  if (trimmedTitle.length > EVAL_MAX_TITLE_CHARS) {
    return `Title must be at most ${EVAL_MAX_TITLE_CHARS} characters`;
  }
  if (input.prompt.trim().length === 0 && input.suiteChoice === 'none') {
    return 'Prompt is required when no suite is selected';
  }
  if (input.suiteChoice !== 'none' && !input.previewDefinition) {
    return input.suiteDetailError
      ? 'Could not load the selected suite definition. Retry before creating.'
      : 'Wait for the selected suite definition to load.';
  }
  if (input.suiteChoice !== 'none' && !input.suiteSource) {
    return 'Select a bundled preset or a custom suite';
  }
  if (input.hasCommands && !input.commandsConfirmed) {
    return 'Confirm the command criteria warning before creating this eval.';
  }
  const repeat = Number(input.repeatCount);
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > EVAL_MAX_REPEATS) {
    return `Repeats must be between 1 and ${EVAL_MAX_REPEATS}`;
  }
  return null;
}
