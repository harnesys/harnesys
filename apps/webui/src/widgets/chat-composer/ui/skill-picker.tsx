import type { PickerStrings } from '../model/picker-option';
import type { SkillOption } from '../model/skill-source';
import { type PickerAnchor, PickerMenu } from './picker-menu';

export interface SkillPickerProps {
  options: readonly SkillOption[];
  loading: boolean;
  anchor: PickerAnchor;
  ariaLabel?: string;
  strings?: PickerStrings;
  testId?: string;
  onEdit?(option: SkillOption): void;
  onPick(option: SkillOption): void;
  onClose(): void;
  onEsc(): void;
}
const SKILL_STRINGS: PickerStrings = {
  placeholder: 'Search skills',
  loading: 'Loading skills…',
  empty: 'The agent has no available skills',
  noMatch: (query: string) => `No skills match "${query}"`,
};
export function SkillPicker({
  options,
  loading,
  anchor,
  ariaLabel = 'Attach a skill',
  strings = SKILL_STRINGS,
  testId = 'skill-picker',
  onEdit,
  onPick,
  onClose,
  onEsc,
}: SkillPickerProps) {
  const items = options.map((option) => ({
    id: option.name,
    title: option.name,
    description: option.description,
    icon: 'skill' as const,
    skill: option,
  }));
  return (
    <PickerMenu
      options={items}
      loading={loading}
      anchor={anchor}
      testId={testId}
      searchTestId={`${testId}-search`}
      ariaLabel={ariaLabel}
      strings={strings}
      titleClassName="font-mono font-medium text-xs"
      rowEdit={
        onEdit
          ? (item) =>
              item.skill.editable === true
                ? {
                    label: 'Edit skill',
                    testId: `${testId}-edit-${item.skill.name}`,
                    onClick: () => onEdit(item.skill),
                  }
                : null
          : undefined
      }
      onPick={(item) => onPick(item.skill)}
      onClose={onClose}
      onEsc={onEsc}
    />
  );
}
