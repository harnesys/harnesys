import type { EvalExternalRunnerInfo, EvalParticipantTarget } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { BotIcon, PlusIcon, TerminalIcon } from 'lucide-react';
import { useState } from 'react';
import { orgScopedAgentsQuery } from '@/shared/api';
import { evalRunnersQuery } from '@/shared/api/eval-bench';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { primaryModelText } from '../model/eval-model';

function unavailableHint(runner: EvalExternalRunnerInfo): string {
  if (runner.unavailableReason === 'binary_missing') {
    return runner.minimumVersion
      ? `CLI binary not found on the server host. Install ${runner.label} ${runner.minimumVersion}+.`
      : 'CLI binary not found on the server host.';
  }
  if (runner.unavailableReason === 'auth_missing') {
    return 'CLI is not signed in on the server host.';
  }
  if (runner.unavailableReason === 'version_unsupported') {
    if (runner.minimumVersion === undefined) {
      return `${runner.label} version is not supported on the server host.`;
    }
    if (runner.installedVersion !== undefined) {
      return `${runner.label} ${runner.minimumVersion}+ is required (found ${runner.installedVersion}). Upgrade the CLI on the server host.`;
    }
    return `Could not determine the ${runner.label} version. Install ${runner.label} ${runner.minimumVersion}+ on the server host.`;
  }
  return 'Unavailable on the server host.';
}

function availableHint(runner: EvalExternalRunnerInfo): string {
  const base =
    'Adds with the runner default model; edit model, effort, and variant in the sidebar.';
  if (runner.minimumVersion === undefined) {
    return base;
  }
  const found = runner.installedVersion === undefined ? '' : ` (found ${runner.installedVersion})`;
  return `Requires ${runner.label} ${runner.minimumVersion}+${found}. ${base}`;
}

function errorText(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

function ExternalRunnerRow({
  runner,
  saving,
  onAdd,
}: {
  runner: EvalExternalRunnerInfo;
  saving: boolean;
  onAdd: (target: EvalParticipantTarget) => Promise<void>;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border bg-card/50 px-2.5 py-2">
      <TerminalIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-sm">{runner.label}</span>
          {runner.installedVersion === undefined ? null : (
            <span className="shrink-0 text-muted-foreground text-xs">
              v{runner.installedVersion}
            </span>
          )}
          <Badge
            variant="outline"
            className={
              runner.available
                ? 'border-status-ok/30 bg-status-ok/10 text-status-ok'
                : 'text-muted-foreground'
            }
          >
            {runner.available ? 'Available' : 'Unavailable'}
          </Badge>
        </span>
        <span
          className="truncate text-muted-foreground text-xs"
          title={runner.available ? availableHint(runner) : unavailableHint(runner)}
        >
          {runner.available ? availableHint(runner) : unavailableHint(runner)}
        </span>
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={saving || !runner.available}
        title={runner.available ? `Add ${runner.label} column` : unavailableHint(runner)}
        onClick={() => void onAdd({ kind: 'external', runnerId: runner.id })}
      >
        <PlusIcon />
        Add column
      </Button>
    </div>
  );
}

export function EvalAddColumnDialog({
  orgId,
  onClose,
  onAdd,
}: {
  orgId: string;
  onClose: () => void;
  onAdd: (target: EvalParticipantTarget) => Promise<void>;
}) {
  const agentsQuery = useQuery({ ...orgScopedAgentsQuery(orgId), enabled: Boolean(orgId) });
  const runnersQuery = useQuery({ ...evalRunnersQuery(orgId), enabled: Boolean(orgId) });
  const [tab, setTab] = useState('agents');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agents = (agentsQuery.data?.items ?? []).filter((agent) => agent.status === 'active');
  const runners = runnersQuery.data?.runners ?? [];

  const add = async (target: EvalParticipantTarget) => {
    setSaving(true);
    setError(null);
    try {
      await onAdd(target);
      onClose();
    } catch (caught) {
      setError(errorText(caught, 'Could not add column'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="flex max-h-[90vh] flex-col sm:max-w-2xl"
        data-testid="eval-add-column-dialog"
      >
        <DialogHeader>
          <DialogTitle>Add column</DialogTitle>
          <DialogDescription>
            Pick an org agent or an external harness. The column is added with its defaults; edit
            its settings in the right sidebar.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive text-sm"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (typeof value === 'string') {
              setTab(value);
            }
          }}
          className="min-h-0 flex-1"
        >
          <TabsList variant="line" className="shrink-0">
            <TabsTrigger value="agents">Agents</TabsTrigger>
            <TabsTrigger value="external">External runners</TabsTrigger>
          </TabsList>
          <TabsContent value="agents" className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="flex flex-col gap-1.5">
              {agentsQuery.isPending ? (
                <div className="flex items-center gap-2 py-3 text-muted-foreground text-xs">
                  <Spinner className="size-3.5" /> Loading agents…
                </div>
              ) : null}
              {agentsQuery.isError ? (
                <div className="flex flex-wrap items-center gap-2 text-destructive text-xs">
                  Could not load agents: {agentsQuery.error.message}
                  <Button variant="outline" size="xs" onClick={() => void agentsQuery.refetch()}>
                    Retry
                  </Button>
                </div>
              ) : null}
              {agentsQuery.isSuccess && agents.length === 0 ? (
                <p className="text-muted-foreground text-xs">No active agents in this org.</p>
              ) : null}
              {agents.map((agent) => (
                <div
                  key={agent.id}
                  className="flex min-w-0 items-center gap-2 rounded-lg border bg-card/50 px-2.5 py-2"
                >
                  <BotIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-sm">{agent.name}</span>
                    <span className="truncate text-muted-foreground text-xs">
                      {agent.role} · Model: {primaryModelText(agent.primaryModel)}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => void add({ kind: 'agent', agentId: agent.id })}
                  >
                    <PlusIcon />
                    Add column
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>
          <TabsContent value="external" className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="flex flex-col gap-1.5">
              {runnersQuery.isPending ? (
                <div className="flex items-center gap-2 py-3 text-muted-foreground text-xs">
                  <Spinner className="size-3.5" /> Checking external runners…
                </div>
              ) : null}
              {runnersQuery.isError ? (
                <div className="flex flex-wrap items-center gap-2 text-destructive text-xs">
                  Could not check external runners: {runnersQuery.error.message}
                  <Button variant="outline" size="xs" onClick={() => void runnersQuery.refetch()}>
                    Retry
                  </Button>
                </div>
              ) : null}
              {runnersQuery.isSuccess && runners.length === 0 ? (
                <p className="text-muted-foreground text-xs">
                  No external runners are configured on the server host.
                </p>
              ) : null}
              {runners.map((runner) => (
                <ExternalRunnerRow key={runner.id} runner={runner} saving={saving} onAdd={add} />
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
