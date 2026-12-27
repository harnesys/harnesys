import type { OrgSkill } from '@harnesys/contracts';
import { useMutation } from '@tanstack/react-query';
import { Undo2Icon } from 'lucide-react';
import { restoreSystemSkill } from '@/shared/api/org-skills';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowHeader, RowList } from '@/shared/ui/capability-rows';
import { toast } from '@/shared/ui/toast';
import { SkillRow } from './skill-row';

interface SystemSkillsSectionProps {
  orgId: string;
  skills: OrgSkill[];
  expandedId: string | null;
  onToggle: (id: string) => void;
  rowId: (skill: OrgSkill) => string;
  onChanged: () => Promise<unknown>;
}

export function SystemSkillsSection({
  orgId,
  skills,
  expandedId,
  onToggle,
  rowId,
  onChanged,
}: SystemSkillsSectionProps) {
  const restore = useMutation({
    mutationFn: (name: string) => restoreSystemSkill(name),
    onSuccess: async (_result, name) => {
      await onChanged();
      toast.add({ title: 'System skill reset to bundled', description: name });
    },
    onError: (error) =>
      toast.add({ title: error instanceof Error ? error.message : 'Reset failed' }),
  });

  const restoreAll = useMutation({
    mutationFn: async (names: string[]) => {
      for (const name of names) {
        await restoreSystemSkill(name);
      }
      return names.length;
    },
    onSuccess: async (count) => {
      await onChanged();
      toast.add({
        title: 'System skills reset to bundled',
        description: `${count} skill${count === 1 ? '' : 's'}`,
      });
    },
    onError: (error) =>
      toast.add({ title: error instanceof Error ? error.message : 'Reset failed' }),
  });

  const resetSystemSkill = (name: string) => {
    void alert
      .confirm({
        title: `Reset "${name}" to the bundled version?`,
        description:
          'Any local edits to this system skill will be lost. The bundled copy from the app is restored.',
        confirmText: 'Reset to bundled',
        variant: 'destructive',
        testId: 'reset-system-skill-confirm',
      })
      .then((ok) => {
        if (ok) {
          restore.mutate(name);
        }
      });
  };

  const resetAllSystemSkills = (names: string[]) => {
    void alert
      .confirm({
        title: 'Reset all system skills to bundled?',
        description:
          'Any local edits to these system skills will be lost. The bundled copies from the app are restored.',
        confirmText: 'Reset to bundled',
        variant: 'destructive',
        testId: 'reset-all-system-skills-confirm',
      })
      .then((ok) => {
        if (ok) {
          restoreAll.mutate(names);
        }
      });
  };

  return (
    <section className="flex flex-col gap-1">
      <RowHeader
        label="System"
        count={skills.length}
        description="Bundled with the app, seeded on first start."
      >
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          data-testid="reset-all-system-skills"
          disabled={!orgId || restore.isPending || restoreAll.isPending}
          onClick={() => resetAllSystemSkills(skills.map((skill) => skill.name))}
        >
          <Undo2Icon />
          Reset to bundled
        </Button>
      </RowHeader>
      <RowList>
        {skills.map((skill) => (
          <SkillRow
            key={rowId(skill)}
            skill={skill}
            expanded={expandedId === rowId(skill)}
            onToggle={() => onToggle(rowId(skill))}
            actions={
              skill.updateAvailable ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  disabled={restore.isPending || restoreAll.isPending}
                  onClick={() => resetSystemSkill(skill.name)}
                >
                  <Undo2Icon />
                  Reset to bundled
                </Button>
              ) : undefined
            }
          />
        ))}
      </RowList>
    </section>
  );
}
