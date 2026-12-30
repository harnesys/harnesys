import { dialog } from '@/shared/services/overlay';
import { CreateSkillDialog } from '../ui/skill-dialogs';
export function openCreateSkillDialog(options?: { title?: string; description?: string }) {
  return dialog.open(CreateSkillDialog, {
    title: options?.title ?? 'New skill',
    description:
      options?.description ?? 'Writes a SKILL.md into the skills directory of this organization.',
    className: 'sm:max-w-lg',
    testId: 'create-skill-dialog',
  });
}
