import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';

const ONE_PAGE_CHARS = 8000;

export function SkillEditorFields({
  isCreate,
  isPersonal,
  skillName,
  onSkillNameChange,
  description,
  onDescriptionChange,
  whenToUse,
  onWhenToUseChange,
  instructions,
  onInstructionsChange,
  showNote,
  note,
  onNoteChange,
}: {
  isCreate: boolean;
  isPersonal: boolean;
  skillName: string;
  onSkillNameChange(value: string): void;
  description: string;
  onDescriptionChange(value: string): void;
  whenToUse: string;
  onWhenToUseChange(value: string): void;
  instructions: string;
  onInstructionsChange(value: string): void;
  showNote: boolean;
  note: string;
  onNoteChange(value: string): void;
}) {
  return (
    <>
      {isCreate ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-skill-name" className="font-medium text-xs">
            Name
          </label>
          <Input
            id="edit-skill-name"
            value={skillName}
            className="font-mono"
            placeholder="writing-plans"
            onChange={(event) => onSkillNameChange(event.target.value)}
            data-testid="edit-skill-name"
          />
          <p className="text-muted-foreground text-xs">
            {isPersonal
              ? 'Kebab-case folder name under your personal skills directory.'
              : 'Kebab-case folder name under the organization skills directory.'}
          </p>
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <label htmlFor="edit-skill-description" className="font-medium text-xs">
          Description
        </label>
        <Input
          id="edit-skill-description"
          value={description}
          placeholder="Reviews pull requests for risk and clarity"
          onChange={(event) => onDescriptionChange(event.target.value)}
          data-testid="edit-skill-description"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="edit-skill-when" className="font-medium text-xs">
          When to use
        </label>
        <Input
          id="edit-skill-when"
          value={whenToUse}
          maxLength={500}
          placeholder="When the user asks for a PR review"
          onChange={(event) => onWhenToUseChange(event.target.value)}
          data-testid="edit-skill-when"
        />
        <p className="text-muted-foreground text-xs">
          Required trigger guidance: situations, keywords or task types that match this skill.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="edit-skill-instructions" className="font-medium text-xs">
            Instructions
          </label>
          <span
            className={
              instructions.length > ONE_PAGE_CHARS
                ? 'font-mono text-[10px] text-status-warn'
                : 'font-mono text-[10px] text-muted-foreground'
            }
            data-testid="edit-skill-size"
          >
            {instructions.length} chars
            {instructions.length > ONE_PAGE_CHARS
              ? ' · longer than one page, move detail into Files'
              : ''}
          </span>
        </div>
        <Textarea
          id="edit-skill-instructions"
          value={instructions}
          placeholder="Markdown body for the skill"
          onChange={(event) => onInstructionsChange(event.target.value)}
          className="min-h-64 resize-y font-mono text-xs leading-relaxed"
          data-testid="edit-skill-instructions"
        />
      </div>
      {showNote ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-skill-note" className="font-medium text-xs">
            Change note (optional)
          </label>
          <Input
            id="edit-skill-note"
            value={note}
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder="Why this version changed"
            data-testid="edit-skill-note"
          />
        </div>
      ) : null}
    </>
  );
}
