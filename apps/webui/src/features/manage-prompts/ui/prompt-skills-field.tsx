import { PROMPT_SKILLS_MAX } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { XIcon, ZapIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { orgSkillsQuery } from '@/shared/api/org-skills';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';

export function PromptSkillsField({
  orgId,
  skills,
  error,
  onChange,
}: {
  orgId: string;
  skills: string[];
  error: string | null;
  onChange: (skills: string[]) => void;
}) {
  const skillsResult = useQuery(orgSkillsQuery(orgId));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  const catalogSkillNames = [
    ...new Set(
      (skillsResult.data?.skills ?? [])
        .filter((skill) => skill.loadable)
        .map((skill) => skill.name),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const availableSkills = catalogSkillNames.filter((skill) => !skills.includes(skill));
  const needle = query.trim().toLowerCase();
  const suggestions = needle
    ? availableSkills.filter((skill) => skill.toLowerCase().includes(needle)).slice(0, 8)
    : [];
  const atLimit = skills.length >= PROMPT_SKILLS_MAX;

  const addSkill = (skill: string) => {
    if (!skills.includes(skill) && skills.length < PROMPT_SKILLS_MAX) {
      onChange([...skills, skill]);
    }
    setQuery('');
  };

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return;
    }
    const exact = availableSkills.find((skill) => skill.toLowerCase() === trimmed.toLowerCase());
    if (exact) {
      addSkill(exact);
      return;
    }
    if (suggestions.length === 1) {
      addSkill(suggestions[0] as string);
    }
  };

  const removeSkill = (skill: string) => {
    onChange(skills.filter((name) => name !== skill));
  };

  let placeholder = 'Add skill (Enter)';
  if (skillsResult.isPending) {
    placeholder = 'Loading skills…';
  } else if (atLimit) {
    placeholder = 'Limit reached';
  } else if (catalogSkillNames.length === 0) {
    placeholder = 'No skills available';
  }

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel>Skills</FieldLabel>
      <div ref={containerRef} className="flex flex-col gap-1.5">
        <div className="flex min-h-7 w-full flex-wrap items-center gap-1 rounded-lg border border-input bg-transparent px-1.5 py-1 text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
          {skills.map((skill) => (
            <span
              key={skill}
              data-testid={`prompt-editor-skill-chip-${skill}`}
              className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs"
            >
              <ZapIcon className="size-2.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{skill}</span>
              <button
                type="button"
                className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                aria-label={`Remove skill ${skill}`}
                disabled={skillsResult.isPending}
                onClick={() => removeSkill(skill)}
              >
                <XIcon className="size-3" />
              </button>
            </span>
          ))}
          <Input
            value={query}
            aria-label="Add skill"
            disabled={skillsResult.isPending || atLimit}
            placeholder={placeholder}
            className="h-5 min-w-28 flex-1 border-0 bg-transparent px-1 py-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
            data-testid="prompt-editor-skills-input"
            onChange={(event) => {
              const next = event.target.value;
              if (next.includes(',') || next.includes('\n')) {
                commit(next.replace(/[,\n]/g, ' '));
              } else {
                setQuery(next);
                const exact = availableSkills.find(
                  (skill) => skill.toLowerCase() === next.trim().toLowerCase(),
                );
                if (exact) {
                  addSkill(exact);
                }
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                commit(query);
              } else if (event.key === 'Backspace' && query.length === 0) {
                const last = skills[skills.length - 1];
                if (last !== undefined) {
                  removeSkill(last);
                }
              }
            }}
            onBlur={(event) => {
              const nextFocus = event.relatedTarget;
              if (nextFocus instanceof Node && containerRef.current?.contains(nextFocus)) {
                return;
              }
              commit(query);
            }}
          />
        </div>
        {suggestions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            {suggestions.map((skill) => (
              <button
                key={skill}
                type="button"
                className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 font-mono text-muted-foreground text-xs outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                data-testid={`prompt-editor-skill-suggestion-${skill}`}
                onClick={() => addSkill(skill)}
              >
                <ZapIcon className="size-2.5" />+ {skill}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <FieldDescription>
        Skills attached to this prompt. Inserting the prompt also inserts these skill chips into the
        composer.
      </FieldDescription>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}
