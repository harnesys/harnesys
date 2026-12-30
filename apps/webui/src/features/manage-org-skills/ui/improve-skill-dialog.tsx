import { useQuery } from '@tanstack/react-query';
import { PencilIcon, SearchIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { orgSkillsQuery } from '@/shared/api/org-skills';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { openSkillEditorDialog } from '../model/open-skill-editor';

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
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) {
      return orgSkills;
    }
    return orgSkills.filter((skill) =>
      [skill.name, skill.description, skill.whenToUse ?? ''].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    );
  }, [orgSkills, search]);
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
      <div className="relative min-w-0">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search skills"
          aria-label="Search skills to improve"
          className="h-8 pl-8"
          data-testid="improve-skill-search"
          autoFocus
        />
      </div>
      <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="px-2 py-3 text-muted-foreground text-xs">
            No skills match &ldquo;{search.trim()}&rdquo;.
          </p>
        ) : null}
        {filtered.map((skill) => (
          <div
            key={skill.name}
            className="flex items-center gap-1 rounded-md border px-2.5 py-2 text-xs"
          >
            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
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
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Edit skill ${skill.name}`}
              title="Edit skill"
              data-testid={`improve-skill-edit-${skill.name}`}
              onClick={() => {
                void openSkillEditorDialog(orgId, skill.name);
              }}
            >
              <PencilIcon />
            </Button>
          </div>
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
