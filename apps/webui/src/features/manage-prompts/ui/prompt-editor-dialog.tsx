import type { Prompt, PromptScope } from '@harnesys/contracts';
import {
  PROMPT_AGENTS_MAX,
  PROMPT_DESCRIPTION_MAX,
  PROMPT_NAME_MAX,
  PROMPT_SKILLS_MAX,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAgentStore } from '@/entities/agent';
import { createPrompt, updatePrompt } from '@/shared/api';
import { orgSkillsQuery } from '@/shared/api/org-skills';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { MarkdownEditor } from '@/shared/ui/markdown-editor';
import { toast } from '@/shared/ui/toast';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';

export interface PromptEditorData {
  orgId: string;
  prompt?: Prompt;
  initialAgentId?: string;
  initialName?: string;
  initialDescription?: string;
  initialSkills?: string[];
}

export function openPromptEditor(data: PromptEditorData): Promise<Prompt | null> {
  return dialog.open(PromptEditorDialog, {
    title: data.prompt ? 'Edit prompt' : 'New prompt',
    description: data.prompt
      ? 'Update this prompt and where agents can use it.'
      : 'Create a reusable prompt that agents can start from or insert with /prompt.',
    className: 'sm:max-w-xl',
    testId: 'prompt-editor-dialog',
    data,
  });
}

function PromptEditorDialog({
  data,
  onResolve,
}: DialogComponentProps<Prompt | null, PromptEditorData>) {
  const queryClient = useQueryClient();
  const orgId = data?.orgId ?? '';
  const prompt = data?.prompt;
  const agents = useAgentStore((state) => state.items);
  const orgAgents = agents
    .filter((agent) => agent.orgId === orgId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const [name, setName] = useState(prompt?.name ?? data?.initialName ?? '');
  const [description, setDescription] = useState(
    prompt?.description ?? data?.initialDescription ?? '',
  );
  const [skills, setSkills] = useState<string[]>(() => prompt?.skills ?? data?.initialSkills ?? []);
  const [scopeKind, setScopeKind] = useState<'org' | 'agents'>(() => {
    if (prompt?.scope?.kind === 'agents') {
      return 'agents';
    }
    if (!prompt && data?.initialAgentId) {
      return 'agents';
    }
    return 'org';
  });
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>(() => {
    if (prompt?.scope?.kind === 'agents') {
      return prompt.scope.agentIds;
    }
    if (!prompt && data?.initialAgentId) {
      return [data.initialAgentId];
    }
    return [];
  });
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!data) {
    return null;
  }

  const trimmedName = name.trim();
  const trimmedDescription = description.trim();
  const nameError = validateName(trimmedName);
  const descriptionError = validateDescription(trimmedDescription);
  const agentsError = validateAgents(scopeKind, selectedAgentIds);
  const skillsError = validateSkills(skills);
  const showErrors = submitted;
  const canSubmit = !saving;
  const submitLabel = submitButtonLabel(saving, Boolean(prompt));

  const toggleAgent = (agentId: string, checked: boolean) => {
    setSelectedAgentIds((current) => {
      if (checked) {
        return current.includes(agentId) ? current : [...current, agentId];
      }
      return current.filter((id) => id !== agentId);
    });
  };

  const submit = async () => {
    setSubmitted(true);
    if (nameError || descriptionError || agentsError || skillsError || !canSubmit) {
      return;
    }
    const scope: PromptScope =
      scopeKind === 'org' ? { kind: 'org' } : { kind: 'agents', agentIds: [...selectedAgentIds] };
    const body = { name: trimmedName, description: trimmedDescription, scope, skills };
    setSaving(true);
    try {
      const saved = prompt
        ? await updatePrompt(orgId, prompt.id, body)
        : await createPrompt(orgId, body);
      await queryClient.invalidateQueries({ queryKey: ['orgs', orgId, 'prompts'] });
      toast.add({
        title: prompt ? 'Prompt updated' : 'Prompt created',
        description: saved.name,
      });
      onResolve?.(saved);
    } catch (error) {
      toast.add({
        title: prompt ? 'Could not update prompt' : 'Could not create prompt',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col gap-4"
      data-testid="prompt-editor"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
        <FieldGroup>
          <Field data-invalid={showErrors && nameError ? true : undefined}>
            <FieldLabel htmlFor="prompt-name">Name</FieldLabel>
            <Input
              id="prompt-name"
              value={name}
              placeholder="Code review"
              autoFocus
              aria-invalid={showErrors && nameError ? true : undefined}
              data-testid="prompt-editor-name"
              onChange={(event) => setName(event.target.value)}
            />
            {showErrors && nameError ? <FieldError>{nameError}</FieldError> : null}
          </Field>
          <Field data-invalid={showErrors && descriptionError ? true : undefined}>
            <FieldLabel htmlFor="prompt-description">Description</FieldLabel>
            <div className="min-h-32 rounded-lg border border-border bg-background/50 px-2 py-1.5">
              <MarkdownEditor
                value={description}
                placeholder="Write the prompt..."
                testId="prompt-editor-description"
                onChange={setDescription}
              />
            </div>
            <FieldDescription>
              Markdown prompt body. It is inserted into the composer and goes to the agent as the
              prompt.
            </FieldDescription>
            {showErrors && descriptionError ? <FieldError>{descriptionError}</FieldError> : null}
          </Field>
          <PromptSkillsField
            orgId={orgId}
            skills={skills}
            error={showErrors ? skillsError : null}
            onChange={setSkills}
          />
          <Field data-invalid={showErrors && agentsError ? true : undefined}>
            <FieldLabel>Scope</FieldLabel>
            <ToggleGroup
              variant="segment"
              aria-label="Prompt scope"
              value={[scopeKind]}
              onValueChange={(value) => {
                const next = value[0];
                if (next === 'org' || next === 'agents') {
                  setScopeKind(next);
                }
              }}
            >
              <ToggleGroupItem value="org" data-testid="prompt-editor-scope-org">
                Entire organization
              </ToggleGroupItem>
              <ToggleGroupItem value="agents" data-testid="prompt-editor-scope-agents">
                Selected agents
              </ToggleGroupItem>
            </ToggleGroup>
            {scopeKind === 'agents' ? (
              <div className="rounded-lg border border-border">
                {orgAgents.length === 0 ? (
                  <p className="px-2.5 py-2 text-muted-foreground text-xs">
                    No agents in this organization.
                  </p>
                ) : (
                  <div className="flex max-h-40 flex-col gap-0.5 overflow-y-auto p-1.5">
                    {orgAgents.map((agent) => {
                      const checkboxId = `prompt-agent-${agent.id}`;
                      const checked = selectedAgentIds.includes(agent.id);
                      return (
                        <label
                          key={agent.id}
                          htmlFor={checkboxId}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm transition-colors hover:bg-muted/60"
                        >
                          <Checkbox
                            id={checkboxId}
                            checked={checked}
                            aria-label={`Select ${agent.name}`}
                            onCheckedChange={(value) => toggleAgent(agent.id, value === true)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{agent.name}</span>
                            {agent.role ? (
                              <span className="block truncate text-muted-foreground text-xs">
                                {agent.role}
                              </span>
                            ) : null}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
            <FieldDescription>
              {scopeKind === 'org'
                ? 'Available to every agent in the organization.'
                : 'Available only to the selected agents.'}
            </FieldDescription>
            {showErrors && agentsError ? <FieldError>{agentsError}</FieldError> : null}
          </Field>
        </FieldGroup>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSubmit} data-testid="prompt-editor-submit">
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

function PromptSkillsField({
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
  const catalogSkillNames = (skillsResult.data?.skills ?? [])
    .filter((skill) => skill.loadable)
    .map((skill) => skill.name);
  const skillNames = [...new Set([...catalogSkillNames, ...skills])].sort((a, b) =>
    a.localeCompare(b),
  );
  const toggleSkill = (skillName: string, checked: boolean) => {
    if (checked) {
      onChange(skills.includes(skillName) ? skills : [...skills, skillName]);
      return;
    }
    onChange(skills.filter((name) => name !== skillName));
  };
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel>Skills</FieldLabel>
      <div className="rounded-lg border border-border">
        {skillsResult.isPending ? (
          <p className="px-2.5 py-2 text-muted-foreground text-xs">Loading skills…</p>
        ) : null}
        {!skillsResult.isPending && skillNames.length === 0 ? (
          <p className="px-2.5 py-2 text-muted-foreground text-xs">
            No skills available in this organization.
          </p>
        ) : null}
        {!skillsResult.isPending && skillNames.length > 0 ? (
          <div className="flex max-h-40 flex-col gap-0.5 overflow-y-auto p-1.5">
            {skillNames.map((skillName) => {
              const checkboxId = `prompt-skill-${skillName}`;
              return (
                <label
                  key={skillName}
                  htmlFor={checkboxId}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 font-mono text-xs transition-colors hover:bg-muted/60"
                >
                  <Checkbox
                    id={checkboxId}
                    checked={skills.includes(skillName)}
                    aria-label={`Select skill ${skillName}`}
                    data-testid={`prompt-editor-skill-${skillName}`}
                    onCheckedChange={(value) => toggleSkill(skillName, value === true)}
                  />
                  <span className="min-w-0 flex-1 truncate">{skillName}</span>
                </label>
              );
            })}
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

function submitButtonLabel(saving: boolean, editing: boolean): string {
  if (saving) {
    return 'Saving…';
  }
  return editing ? 'Save changes' : 'Create prompt';
}

function validateName(name: string): string | null {
  if (name.length === 0) {
    return 'Name is required.';
  }
  if (name.length > PROMPT_NAME_MAX) {
    return `Name must be ${PROMPT_NAME_MAX} characters or fewer.`;
  }
  if (/[/\\:\n\r]/.test(name)) {
    return 'Name cannot contain slashes, colons or newlines.';
  }
  return null;
}

function validateDescription(description: string): string | null {
  if (description.length === 0) {
    return 'Description is required.';
  }
  if (description.length > PROMPT_DESCRIPTION_MAX) {
    return `Description must be ${PROMPT_DESCRIPTION_MAX} characters or fewer.`;
  }
  return null;
}

function validateSkills(skills: readonly string[]): string | null {
  if (skills.length > PROMPT_SKILLS_MAX) {
    return `Select at most ${PROMPT_SKILLS_MAX} skills.`;
  }
  return null;
}

function validateAgents(scopeKind: 'org' | 'agents', agentIds: readonly string[]): string | null {
  if (scopeKind !== 'agents') {
    return null;
  }
  if (agentIds.length === 0) {
    return 'Select at least one agent.';
  }
  if (agentIds.length > PROMPT_AGENTS_MAX) {
    return `Select at most ${PROMPT_AGENTS_MAX} agents.`;
  }
  return null;
}
