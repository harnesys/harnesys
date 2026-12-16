import type { ComposerMode, ComposerModeItem } from '../model/composer-mode';
import type { AttachKind } from '../model/model-input';
import { AttachMenu } from './attach-menu';
import { ModeSelect } from './mode-select';

export function ComposerStartControls({
  allowed,
  disabled,
  modeItems,
  mode,
  onModeChange,
  onPick,
  assistant,
}: {
  allowed: AttachKind[];
  disabled: boolean;
  modeItems: ComposerModeItem[];
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
  onPick: (files: File[]) => void;
  assistant: boolean;
}) {
  return (
    <>
      <AttachMenu allowed={allowed} disabled={disabled} onPick={onPick} />
      {assistant ? null : (
        <ModeSelect modes={modeItems} value={mode} disabled={disabled} onChange={onModeChange} />
      )}
    </>
  );
}
