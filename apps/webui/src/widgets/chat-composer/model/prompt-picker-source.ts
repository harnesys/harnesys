import type { Prompt } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { promptsQuery } from '@/shared/api';
import type { PickerOption, PickerRowEdit } from './picker-option';
export interface PromptPickerOption extends PickerOption {
  prompt: Prompt;
}
export interface PromptPickerScope {
  orgId: string;
  agentId?: string;
}
export interface ComposerPromptOptions {
  options: PromptPickerOption[];
  loading: boolean;
  error: string | null;
}
export function promptRowEdit(
  option: PromptPickerOption,
  onEdit: (option: PromptPickerOption) => void,
): PickerRowEdit | null {
  if (!option.prompt.canEdit) {
    return null;
  }
  return {
    label: 'Edit prompt',
    testId: `prompt-picker-edit-${option.prompt.id}`,
    onClick: () => onEdit(option),
  };
}
export function promptPickerOptions(prompts: readonly Prompt[]): PromptPickerOption[] {
  return prompts.map((prompt) => ({
    id: prompt.id,
    title: prompt.name,
    description: prompt.description,
    tags: prompt.skills,
    icon: 'prompt' as const,
    prompt,
  }));
}
export function useComposerPromptOptions({
  orgId,
  agentId,
  enabled,
}: {
  orgId: string;
  agentId?: string;
  enabled: boolean;
}): ComposerPromptOptions {
  const ready = enabled && Boolean(orgId);
  const result = useQuery({ ...promptsQuery(orgId, agentId), enabled: ready });
  return {
    options: promptPickerOptions(result.data?.prompts ?? []),
    loading: ready && result.isPending,
    error: result.error instanceof Error ? result.error.message : null,
  };
}
