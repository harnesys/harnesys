import { dialog } from '@/shared/services/overlay';
import { SkillEditorDialog, type SkillScope } from '../ui/skill-editor-dialog';

export function openSkillEditorDialog(orgId: string, name: string, scope: SkillScope = 'org') {
  return dialog.open(SkillEditorDialog, {
    title: scope === 'personal' ? `Edit personal skill ${name}` : `Edit skill ${name}`,
    description:
      scope === 'personal'
        ? 'Changes are saved directly to your personal skill.'
        : 'Changes are saved as a new version; previous versions stay available for restore.',
    className: 'sm:max-w-3xl',
    testId: 'skill-editor-dialog',
    data: { orgId, scope, name },
  });
}

export function openCreateSkillDialog(orgId: string, scope: SkillScope = 'org') {
  return dialog.open(SkillEditorDialog, {
    title: scope === 'personal' ? 'New personal skill' : 'New skill',
    description:
      scope === 'personal'
        ? 'Writes a SKILL.md into your personal skills. Only you can see or use it.'
        : 'Writes a SKILL.md into the skills directory of this organization.',
    className: 'sm:max-w-3xl',
    testId: 'skill-editor-dialog',
    data: { orgId, scope },
  });
}
