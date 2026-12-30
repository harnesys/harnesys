import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { orgSkillsQuery } from '@/shared/api/org-skills';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';

export function ImproveSkillDialog({
  data,
  onResolve,
}: DialogComponentProps<string, { orgId: string }>) {
  const orgId = data?.orgId ?? '';
  const skillsQuery = useQuery(orgSkillsQuery(orgId));
  const orgSkills = (skillsQuery.data?.skills ?? []).filter(
    (skill) => skill.origin.kind === 'org' && skill.loadable,
  );
  const [selected, setSelected] = useState<string>('');
  if (skillsQuery.isPending) {
    return <p className="text-muted-foreground text-xs">Loading skills…</p>;
  }
  if (orgSkills.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        No organization skills yet. Create one in Settings → Skills first.
      </p>
    );
  }
  return (
    <div className="flex min-h-0 flex-col gap-3" data-testid="improve-skill-picker">
      <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {orgSkills.map((skill) => (
          <label
            key={skill.name}
            className="flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-xs"
          >
            <input
              type="radio"
              name="improve-skill"
              value={skill.name}
              checked={selected === skill.name}
              onChange={() => setSelected(skill.name)}
              className="mt-0.5"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-mono text-foreground">{skill.name}</span>
              <span className="text-muted-foreground">{skill.description}</span>
            </span>
          </label>
        ))}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={selected.length === 0}
          onClick={() => onResolve?.(selected)}
          data-testid="improve-skill-submit"
        >
          Ask agent to propose update
        </Button>
      </DialogFooter>
    </div>
  );
}
