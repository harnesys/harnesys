import {
  EVAL_MAX_PROMPT_CHARS,
  EVAL_MAX_REPEATS,
  EVAL_MAX_TITLE_CHARS,
  type EvalBenchSnapshot,
  type EvalExperimentSuiteSource,
  type EvalSuiteDefinition,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BotIcon, PlusIcon } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import {
  addEvalParticipant,
  createEvalExperimentDraft,
  evalBenchesQueryKey,
  evalBenchQueryKey,
  removeEvalParticipant,
} from '@/shared/api/eval-bench';
import {
  createEvalVariant,
  deleteEvalVariant,
  evalPresetsQuery,
  evalSuiteQuery,
  evalSuitesQuery,
} from '@/shared/api/eval-lab';
import { studioPath } from '@/shared/config/routes';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { EvalLabExperimentSuitePicker } from '../lab/ui/eval-lab-experiment-suite-picker';
import { suiteHasCommandCriteria } from '../lab/ui/eval-lab-suite-preview';
import { useCreateEvalBench } from '../model/use-eval-bench';

const REPEAT_OPTIONS = Array.from({ length: EVAL_MAX_REPEATS }, (_, index) => {
  const value = index + 1;
  return { value: String(value), label: value === 1 ? '1 repeat' : `${value} repeats` };
});

export function EvalNewDialog({ orgId }: { orgId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const preferredAgentId = searchParams.get('agentId')?.trim() || null;
  const createBench = useCreateEvalBench(orgId);
  const presetsQuery = useQuery(evalPresetsQuery(orgId));
  const suitesQuery = useQuery(evalSuitesQuery(orgId));
  const preferredAgentQuery = useQuery({
    ...orgScopedAgentsQuery(orgId),
    enabled: Boolean(orgId && preferredAgentId),
  });
  const preferredAgent = preferredAgentId
    ? (preferredAgentQuery.data?.items.find((agent) => agent.id === preferredAgentId) ?? null)
    : null;
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [suiteChoice, setSuiteChoice] = useState('none');
  const [repeatSuiteChoice, setRepeatSuiteChoice] = useState('');
  const [repeatCount, setRepeatCount] = useState('1');
  const [commandsConfirmed, setCommandsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdBenchId, setCreatedBenchId] = useState<string | null>(null);
  const titleId = useId();
  const promptId = useId();
  const repeatsId = useId();

  const presets = presetsQuery.data?.items ?? [];
  const suites = suitesQuery.data?.items ?? [];
  const selectedPreset = suiteChoice.startsWith('preset:')
    ? presets.find((preset) => `preset:${preset.key}` === suiteChoice)
    : undefined;
  const selectedSuiteId = suiteChoice.startsWith('suite:')
    ? suiteChoice.slice('suite:'.length)
    : '';
  const suiteDetailQuery = useQuery({
    ...evalSuiteQuery(orgId, selectedSuiteId),
    enabled: Boolean(orgId && selectedSuiteId),
  });
  const latestSuiteVersion = suiteDetailQuery.data?.versions.at(-1);
  const previewDefinition: EvalSuiteDefinition | null =
    selectedPreset?.definition ?? latestSuiteVersion?.definition ?? null;

  useEffect(() => {
    if (!previewDefinition || suiteChoice === repeatSuiteChoice) {
      return;
    }
    setRepeatSuiteChoice(suiteChoice);
    setRepeatCount(String(previewDefinition.defaultRepeats));
  }, [previewDefinition, suiteChoice, repeatSuiteChoice]);

  let suiteSource: EvalExperimentSuiteSource | null = null;
  if (selectedPreset) {
    suiteSource = { presetKey: selectedPreset.key, version: selectedPreset.version };
  } else if (selectedSuiteId && latestSuiteVersion) {
    suiteSource = { suiteId: selectedSuiteId, version: latestSuiteVersion.version };
  }
  const hasCommands = previewDefinition ? suiteHasCommandCriteria(previewDefinition) : false;
  const suiteOptions = [
    { value: 'none', label: 'No suite — single prompt' },
    ...presets.map((preset) => ({
      value: `preset:${preset.key}`,
      label: `Preset · ${preset.name} · ${preset.caseCount} cases · v${preset.version}`,
    })),
    ...suites.map((suite) => ({
      value: `suite:${suite.id}`,
      label: `${suite.sourceKind === 'imported' ? 'Imported' : 'Custom'} · ${suite.name} · v${suite.latestVersion}`,
    })),
  ];
  const suitePending = Boolean(selectedSuiteId && suiteDetailQuery.isPending);
  const suiteError = Boolean(selectedSuiteId && suiteDetailQuery.isError);

  const submit = async () => {
    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setError('Title is required');
      return;
    }
    if (trimmedTitle.length > EVAL_MAX_TITLE_CHARS) {
      setError(`Title must be at most ${EVAL_MAX_TITLE_CHARS} characters`);
      return;
    }
    if (prompt.trim().length === 0 && suiteChoice === 'none') {
      setError('Prompt is required when no suite is selected');
      return;
    }
    if (suiteChoice !== 'none' && !previewDefinition) {
      setError(
        suiteError
          ? 'Could not load the selected suite definition. Retry before creating.'
          : 'Wait for the selected suite definition to load.',
      );
      return;
    }
    if (suiteChoice !== 'none' && !suiteSource) {
      setError('Select a bundled preset or a custom suite');
      return;
    }
    if (hasCommands && !commandsConfirmed) {
      setError('Confirm the command criteria warning before creating this eval.');
      return;
    }
    const repeat = Number(repeatCount);
    if (!Number.isInteger(repeat) || repeat < 1 || repeat > EVAL_MAX_REPEATS) {
      setError(`Repeats must be between 1 and ${EVAL_MAX_REPEATS}`);
      return;
    }
    setBusy(true);
    setError(null);
    setCreatedBenchId(null);
    let createdId: string | null = null;
    try {
      let snapshot: EvalBenchSnapshot;
      if (suiteChoice === 'none' || !suiteSource) {
        snapshot = await createBench.mutateAsync({
          title: trimmedTitle,
          prompt,
          repeatCount: repeat,
        });
        createdId = snapshot.bench.id;
        setCreatedBenchId(createdId);
      } else {
        const seed = await createEvalVariant(orgId, {
          name: `Eval seed ${Date.now()}`,
          source: { kind: 'base' },
        });
        try {
          const created = await createEvalExperimentDraft(orgId, {
            title: trimmedTitle,
            suite: suiteSource,
            variants: [{ variantId: seed.id }],
            repeatCount: repeat,
          });
          createdId = created.bench.id;
          setCreatedBenchId(createdId);
          const seedParticipant = created.participants[0];
          snapshot = seedParticipant
            ? await removeEvalParticipant(orgId, createdId, seedParticipant.id)
            : created;
        } finally {
          await deleteEvalVariant(orgId, seed.id).catch(() => undefined);
        }
      }
      if (preferredAgentId) {
        snapshot = await addEvalParticipant(orgId, createdId, {
          target: { kind: 'agent', agentId: preferredAgentId },
        });
      }
      queryClient.setQueryData(evalBenchQueryKey(orgId, createdId), snapshot);
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
      void navigate(studioPath.eval(orgId, createdId), {
        state: { openAddParticipant: snapshot.participants.length === 0 },
      });
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : 'Request failed';
      if (createdId) {
        setError(`Eval was created, but setup did not finish: ${reason}`);
      } else {
        setError(reason);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          void navigate(studioPath.desk(orgId));
        }
      }}
    >
      <DialogContent
        className="flex max-h-[90vh] flex-col sm:max-w-3xl"
        data-testid="eval-new-dialog"
      >
        <DialogHeader>
          <DialogTitle>New eval</DialogTitle>
          <DialogDescription>
            Create an eval with one prompt, optional suite and repeats, then add participants on its
            board page.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          data-testid="eval-create-form"
        >
          {preferredAgentId ? (
            <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2 text-xs">
              <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span>
                First participant:{' '}
                <span className="font-medium">{preferredAgent?.name ?? 'Selected agent'}</span>
              </span>
            </div>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Task</CardTitle>
              <CardDescription>
                The title names the eval; the prompt runs across every participant unless a suite is
                selected.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <label htmlFor={titleId} className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-muted-foreground text-xs">Title</span>
                <Input
                  id={titleId}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Eval title"
                  maxLength={EVAL_MAX_TITLE_CHARS}
                  autoFocus
                />
              </label>
              <label htmlFor={promptId} className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-muted-foreground text-xs">Prompt / task</span>
                <Textarea
                  id={promptId}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder={
                    suiteChoice === 'none'
                      ? 'Prompt sent to every participant'
                      : 'Optional when a suite is selected — suite cases supply their own prompts'
                  }
                  className="max-h-72 min-h-28"
                  maxLength={EVAL_MAX_PROMPT_CHARS}
                />
              </label>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Suite and repeats (optional)</CardTitle>
              <CardDescription>
                Run the single task, or pin a preset/custom suite version and repeat every case.
                Presets and suites are managed from the Evals sidebar header.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <EvalLabExperimentSuitePicker
                suiteChoice={suiteChoice}
                options={suiteOptions}
                busy={busy}
                presetsError={presetsQuery.isError ? presetsQuery.error.message : null}
                suitesError={suitesQuery.isError ? suitesQuery.error.message : null}
                suitePending={suitePending}
                suiteError={
                  suiteDetailQuery.isError && suiteDetailQuery.error
                    ? suiteDetailQuery.error.message
                    : null
                }
                previewDefinition={previewDefinition}
                isPreset={Boolean(selectedPreset)}
                hasCommands={hasCommands}
                commandsConfirmed={commandsConfirmed}
                onSuiteChange={(next) => {
                  setSuiteChoice(next);
                  setCommandsConfirmed(false);
                  setError(null);
                }}
                onCommandsConfirmed={setCommandsConfirmed}
                onRetrySuite={() => void suiteDetailQuery.refetch()}
              />
              <label htmlFor={repeatsId} className="flex max-w-40 flex-col gap-1.5 text-sm">
                <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  Repeats
                </span>
                <Select
                  items={REPEAT_OPTIONS}
                  value={repeatCount}
                  onValueChange={(value) => {
                    if (typeof value === 'string') {
                      setRepeatCount(value);
                    }
                  }}
                >
                  <SelectTrigger id={repeatsId} className="w-full" aria-label="Repeats">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start">
                    {REPEAT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </CardContent>
          </Card>

          {error ? (
            <div
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-3"
              role="alert"
            >
              <p className="text-destructive text-sm">{error}</p>
              {createdBenchId ? (
                <Link
                  to={studioPath.eval(orgId, createdBenchId)}
                  className={buttonVariants({ variant: 'outline', size: 'sm', className: 'mt-2' })}
                >
                  Open created eval
                </Link>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
            <span className="text-muted-foreground text-xs">
              You will add participants on the board after creating the eval.
            </span>
            <Button
              type="submit"
              disabled={busy || suitePending || (hasCommands && !commandsConfirmed)}
              data-testid="eval-create-submit"
            >
              <PlusIcon />
              {busy ? 'Creating…' : 'Create eval'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
