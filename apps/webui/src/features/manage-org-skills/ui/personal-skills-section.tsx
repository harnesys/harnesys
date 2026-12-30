import type { OrgSkill } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { deletePersonalSkill, orgSkillsQueryKey } from '@/shared/api/org-skills';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowHeader, RowList } from '@/shared/ui/capability-rows';
import { toast } from '@/shared/ui/toast';
import { openCreateSkillDialog, openSkillEditorDialog } from '../model/open-skill-editor';
import { SkillRow } from './skill-row';

export function PersonalSkillsSection({
  orgId,
  skills,
  expandedId,
  onToggle,
}: {
  orgId: string;
  skills: readonly OrgSkill[];
  expandedId: string | null;
  onToggle: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: orgSkillsQueryKey(orgId) });

  const removePersonal = useMutation({
    mutationFn: (name: string) => deletePersonalSkill(orgId, name),
    onSuccess: async (_result, name) => {
      await invalidate();
      toast.add({ title: 'Personal skill deleted', description: name });
    },
    onError: (error) =>
      toast.add({
        title: error instanceof Error ? error.message : 'Could not delete personal skill',
      }),
  });

  const deletePersonal = (name: string) => {
    void alert
      .confirm({
        title: `Delete personal skill "${name}"?`,
        description: 'The skill directory is removed from your personal skills.',
        confirmText: 'Delete',
        variant: 'destructive',
        testId: 'delete-personal-skill-confirm',
      })
      .then((ok) => {
        if (ok) {
          removePersonal.mutate(name);
        }
      });
  };

  return (
    <section className="flex flex-col gap-1">
      <RowHeader
        label="Personal"
        count={skills.length}
        description="Only you: loaded in runs you start, never shown to teammates."
      >
        <Button
          variant="outline"
          size="sm"
          disabled={!orgId}
          onClick={() => {
            void openCreateSkillDialog(orgId, 'personal').then((created) => {
              if (created) {
                void invalidate();
              }
            });
          }}
          data-testid="personal-skill-create"
        >
          <PlusIcon />
          Personal skill
        </Button>
      </RowHeader>
      {skills.length > 0 ? (
        <RowList>
          {skills.map((skill) => {
            const id = `personal:${skill.name}`;
            return (
              <SkillRow
                key={id}
                skill={skill}
                expanded={expandedId === id}
                onToggle={() => onToggle(id)}
                actions={
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground"
                      onClick={() => {
                        void openSkillEditorDialog(orgId, skill.name, 'personal').then((saved) => {
                          if (saved) {
                            void invalidate();
                          }
                        });
                      }}
                      data-testid={`personal-skill-edit-${skill.name}`}
                    >
                      <PencilIcon />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      disabled={removePersonal.isPending}
                      onClick={() => deletePersonal(skill.name)}
                    >
                      <Trash2Icon />
                      Delete
                    </Button>
                  </>
                }
              />
            );
          })}
        </RowList>
      ) : (
        <p className="rounded-md border border-dashed px-3 py-2.5 text-muted-foreground text-sm leading-snug">
          No personal skills yet. Create one here or ask Genie to create it with scope
          &quot;personal&quot;.
        </p>
      )}
    </section>
  );
}
