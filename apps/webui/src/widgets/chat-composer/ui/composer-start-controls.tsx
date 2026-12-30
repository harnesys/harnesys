import { ScrollTextIcon, ZapIcon } from 'lucide-react';
import { InputGroupButton } from '@/shared/ui/input-group';
import type { ComposerMode, ComposerModeItem } from '../model/composer-mode';
import type { AttachKind } from '../model/model-input';
import { AttachMenu } from './attach-menu';
import { PICKER_WIDTH } from './composer-editor-helpers';
import { ModeSelect } from './mode-select';
import type { PickerAnchor } from './picker-menu';

function pickerAnchorAt(button: HTMLElement): PickerAnchor {
  const rect = button.getBoundingClientRect();
  return {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - PICKER_WIDTH - 8)),
    bottom: Math.max(8, window.innerHeight - rect.top + 8),
  };
}

export function ComposerStartControls({
  allowed,
  disabled,
  modeItems,
  mode,
  onModeChange,
  onPick,
  onOpenPrompts,
  onOpenSkills,
  assistant,
}: {
  allowed: AttachKind[];
  disabled: boolean;
  modeItems: ComposerModeItem[];
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
  onPick: (files: File[]) => void;
  onOpenPrompts: (anchor: PickerAnchor) => void;
  onOpenSkills: (anchor: PickerAnchor) => void;
  assistant: boolean;
}) {
  return (
    <>
      <AttachMenu allowed={allowed} disabled={disabled} onPick={onPick} />
      <InputGroupButton
        size="icon-xs"
        variant="ghost"
        disabled={disabled}
        title="Prompts"
        aria-label="Prompts"
        data-testid="composer-prompts-button"
        onClick={(event) => onOpenPrompts(pickerAnchorAt(event.currentTarget))}
      >
        <ScrollTextIcon />
        <span className="sr-only">Prompts</span>
      </InputGroupButton>
      <InputGroupButton
        size="icon-xs"
        variant="ghost"
        disabled={disabled}
        title="Skills"
        aria-label="Skills"
        data-testid="composer-skills-button"
        onClick={(event) => onOpenSkills(pickerAnchorAt(event.currentTarget))}
      >
        <ZapIcon />
        <span className="sr-only">Skills</span>
      </InputGroupButton>
      {assistant ? null : (
        <ModeSelect modes={modeItems} value={mode} disabled={disabled} onChange={onModeChange} />
      )}
    </>
  );
}
