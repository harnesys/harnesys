import { type ReactNode, useMemo, useState } from 'react';
import type { Agent } from '@/entities/agent';
import { useSelectedThread, useThreadEvents } from '@/features/desk';
import { openAgentGraphEditorDialog, updateAgentGraphTrace } from '@/features/manage-agent';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import { activeStepOf, collectGraphTraceRuns, type GraphTraceRun } from '../model/graph-trace';
import { TraceGraphMap } from './graph-trace-map';
import { TraceSequence } from './graph-trace-sequence';
import { TraceStepRow } from './graph-trace-step-row';
import { Section, SectionEmpty } from './section';

function runLabel(run: GraphTraceRun, index: number): string {
  let status = '';
  if (run.failed !== undefined) {
    status = ' · failed';
  } else if (!run.completed) {
    status = ' · live';
  }
  return `Run #${index + 1} · ${run.steps.length} steps${status}`;
}

function TraceToggle({ agent }: { agent: Agent }) {
  const [saving, setSaving] = useState(false);
  const enabled = agent.graphTrace === true;
  const onChange = async (next: boolean) => {
    setSaving(true);
    try {
      await updateAgentGraphTrace(agent.orgId, agent.id, next);
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not update graph trace',
      });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex items-start gap-2 px-1.5">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-[11px] leading-tight">Record graph trace</p>
        <p className="pt-0.5 text-[10px] text-muted-foreground leading-snug">
          Debug only. Records node transitions, route decisions and timings for new runs of this
          agent.
        </p>
      </div>
      <Switch
        size="sm"
        checked={enabled}
        disabled={saving}
        aria-label="Record graph trace"
        data-testid="graph-trace-toggle"
        onCheckedChange={(checked) => {
          void onChange(checked === true);
        }}
      />
    </div>
  );
}

export function GraphTracePane({ agent }: { agent: Agent }) {
  const thread = useSelectedThread();
  const events = useThreadEvents(thread?.id ?? null);
  const runs = useMemo<GraphTraceRun[]>(() => collectGraphTraceRuns(events), [events]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedStep, setSelectedStep] = useState<number | null>(null);
  const run = runs.find((item) => item.runId === selectedRunId) ?? runs[runs.length - 1];
  const activeStep = run ? activeStepOf(run, selectedStep) : undefined;
  const enabled = agent.graphTrace === true;

  const selectNode = (nodeId: string) => {
    if (!run) {
      return;
    }
    for (let index = run.steps.length - 1; index >= 0; index -= 1) {
      const step = run.steps[index];
      if (step?.nodeId === nodeId) {
        setSelectedStep(step.step);
        return;
      }
    }
  };

  let body: ReactNode;
  if (!thread) {
    body = <SectionEmpty>No thread selected.</SectionEmpty>;
  } else if (!run) {
    body = (
      <SectionEmpty>
        {enabled
          ? 'No traced run yet. Send a message — the next graph run will appear here.'
          : 'Tracing is off. Turn on Record graph trace, then send a message to inspect node transitions and routing decisions.'}
      </SectionEmpty>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        {runs.length > 1 ? (
          <Select
            value={run.runId}
            onValueChange={(value) => {
              if (typeof value === 'string') {
                setSelectedRunId(value);
                setSelectedStep(null);
              }
            }}
          >
            <SelectTrigger className="w-full" size="sm" data-testid="graph-trace-run-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {runs.map((item, index) => (
                <SelectItem key={item.runId} value={item.runId}>
                  {runLabel(item, index)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {run.failed !== undefined ? (
          <p className="px-1.5 text-[10px] text-destructive leading-snug">
            Run failed: {run.failed}
          </p>
        ) : null}
        <TraceGraphMap
          agent={agent}
          run={run}
          activeStep={activeStep}
          onSelectNode={selectNode}
          onOpenEditor={() => {
            void openAgentGraphEditorDialog(agent, agent.orgId);
          }}
        />
        <TraceSequence
          run={run}
          activeStep={activeStep?.step ?? null}
          onSelect={(step) => setSelectedStep(step)}
        />
        <ol className="flex flex-col">
          {run.steps.map((step) => (
            <TraceStepRow
              key={step.step}
              agent={agent}
              step={step}
              selected={activeStep?.step === step.step}
              onSelect={() => setSelectedStep(step.step)}
            />
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div className="flex flex-col" data-testid="graph-trace-pane">
      <Section label="Tracing">
        <TraceToggle agent={agent} />
      </Section>
      <Section label="Graph trace" hint={run ? `${run.steps.length} steps` : undefined}>
        {body}
      </Section>
    </div>
  );
}
