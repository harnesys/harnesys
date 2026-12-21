import type { EvalParticipantTarget } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { BotIcon, LayersIcon, PlusIcon, SearchIcon, TerminalIcon } from 'lucide-react';
import { useState } from 'react';
import { topLevelAgents } from '@/entities/agent';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import { evalRunnersQuery } from '@/shared/api/eval-bench';
import { evalVariantsQuery } from '@/shared/api/eval-lab';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { primaryModelText, variantModelText } from '../model/eval-model';
import {
  agentKey,
  agentMatches,
  availableHint,
  runnerKey,
  runnerMatches,
  SelectableRow,
  unavailableHint,
  variantKey,
  variantMatches,
} from './eval-add-column-rows';

function errorText(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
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
  const variantsQuery = useQuery({ ...evalVariantsQuery(orgId), enabled: Boolean(orgId) });
  const runnersQuery = useQuery({ ...evalRunnersQuery(orgId), enabled: Boolean(orgId) });
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalizedQuery = query.trim().toLowerCase();
  const agents = topLevelAgents(
    (agentsQuery.data?.items ?? []).filter((agent) => agent.status === 'active'),
  );
  const variants = variantsQuery.data?.items ?? [];
  const runners = runnersQuery.data?.runners ?? [];
  const filteredAgents = agents.filter((agent) => agentMatches(agent, normalizedQuery));
  const filteredVariants = variants.filter((variant) => variantMatches(variant, normalizedQuery));
  const filteredRunners = runners.filter((runner) => runnerMatches(runner, normalizedQuery));
  const selectedItems: Array<{ key: string; target: EvalParticipantTarget }> = [
    ...agents
      .filter((agent) => selected.has(agentKey(agent.id)))
      .map((agent) => ({
        key: agentKey(agent.id),
        target: { kind: 'agent' as const, agentId: agent.id },
      })),
    ...variants
      .filter((variant) => selected.has(variantKey(variant.id)))
      .map((variant) => ({
        key: variantKey(variant.id),
        target: { kind: 'variant' as const, variantId: variant.id },
      })),
    ...runners
      .filter((runner) => runner.available && selected.has(runnerKey(runner.id)))
      .map((runner) => ({
        key: runnerKey(runner.id),
        target: { kind: 'external' as const, runnerId: runner.id },
      })),
  ];
  const selectedCount = selectedItems.length;
  const noMatches =
    agentsQuery.isSuccess &&
    variantsQuery.isSuccess &&
    runnersQuery.isSuccess &&
    filteredAgents.length === 0 &&
    filteredVariants.length === 0 &&
    filteredRunners.length === 0;

  const toggle = (key: string, disabled = false) => {
    if (disabled) {
      return;
    }
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const addSelected = async (closeAfter: boolean) => {
    if (selectedItems.length === 0) {
      return;
    }
    setSaving(true);
    setError(null);
    const added: string[] = [];
    try {
      for (const item of selectedItems) {
        await onAdd(item.target);
        added.push(item.key);
      }
      if (closeAfter) {
        onClose();
        return;
      }
      setSelected((previous) => {
        const next = new Set(previous);
        for (const key of added) {
          next.delete(key);
        }
        return next;
      });
      setQuery('');
    } catch (caught) {
      if (added.length > 0) {
        setSelected((previous) => {
          const next = new Set(previous);
          for (const key of added) {
            next.delete(key);
          }
          return next;
        });
      }
      setError(errorText(caught, 'Could not add participants'));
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
          <DialogTitle>Add participants</DialogTitle>
          <DialogDescription>
            Pick one or more agents or external runners to compare. Participants start with default
            settings; edit each participant in the sidebar.
          </DialogDescription>
        </DialogHeader>
        <div className="relative shrink-0">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search agents and external runners…"
            className="pl-8"
            aria-label="Search participants to add"
            data-testid="eval-add-column-search"
          />
        </div>
        {error ? (
          <p
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive text-sm"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          {noMatches ? (
            <p className="py-4 text-center text-muted-foreground text-xs">
              No agents or external runners match “{query.trim()}”.
            </p>
          ) : null}
          {filteredAgents.length > 0 || (normalizedQuery.length === 0 && agentsQuery.isPending) ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                Agents
              </h3>
              {agentsQuery.isPending ? (
                <div className="flex items-center gap-2 py-2 text-muted-foreground text-xs">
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
              {agentsQuery.isSuccess &&
              filteredAgents.length === 0 &&
              normalizedQuery.length === 0 ? (
                <p className="text-muted-foreground text-xs">No active agents in this org.</p>
              ) : null}
              {filteredAgents.map((agent) => {
                const key = agentKey(agent.id);
                return (
                  <SelectableRow
                    key={agent.id}
                    checked={selected.has(key)}
                    onToggle={() => toggle(key)}
                    icon={<BotIcon className="size-4 shrink-0 text-muted-foreground" />}
                    title={agent.name}
                    subtitle={`${agent.role} · Model: ${primaryModelText(agent.primaryModel)}`}
                  />
                );
              })}
            </section>
          ) : null}
          {filteredVariants.length > 0 ||
          (normalizedQuery.length === 0 && variantsQuery.isPending) ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                Saved variants
              </h3>
              {variantsQuery.isPending ? (
                <div className="flex items-center gap-2 py-2 text-muted-foreground text-xs">
                  <Spinner className="size-3.5" /> Loading saved variants…
                </div>
              ) : null}
              {filteredVariants.map((variant) => {
                const key = variantKey(variant.id);
                return (
                  <SelectableRow
                    key={variant.id}
                    checked={selected.has(key)}
                    onToggle={() => toggle(key)}
                    icon={<LayersIcon className="size-4 shrink-0 text-muted-foreground" />}
                    title={variant.name}
                    subtitle={`Model: ${variantModelText(variant)}`}
                    badge={
                      <Badge variant="outline" className="text-muted-foreground">
                        Variant
                      </Badge>
                    }
                  />
                );
              })}
            </section>
          ) : null}
          {filteredRunners.length > 0 ||
          (normalizedQuery.length === 0 && runnersQuery.isPending) ||
          runnersQuery.isError ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                External runners
              </h3>
              {runnersQuery.isPending ? (
                <div className="flex items-center gap-2 py-2 text-muted-foreground text-xs">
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
              {runnersQuery.isSuccess &&
              filteredRunners.length === 0 &&
              normalizedQuery.length === 0 ? (
                <p className="text-muted-foreground text-xs">
                  No external runners are configured on the server host.
                </p>
              ) : null}
              {filteredRunners.map((runner) => {
                const key = runnerKey(runner.id);
                const hint = runner.available ? availableHint(runner) : unavailableHint(runner);
                return (
                  <SelectableRow
                    key={runner.id}
                    checked={runner.available && selected.has(key)}
                    disabled={!runner.available}
                    onToggle={() => toggle(key, !runner.available)}
                    icon={<TerminalIcon className="size-4 shrink-0 text-muted-foreground" />}
                    title={runner.label}
                    subtitle={hint}
                    badge={
                      <>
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
                      </>
                    }
                  />
                );
              })}
            </section>
          ) : null}
        </div>
        <DialogFooter className="flex-wrap items-center justify-between gap-2 sm:shrink-0 sm:justify-between">
          <span className="text-muted-foreground text-xs">
            {selectedCount === 0
              ? 'Select participants to add'
              : `${selectedCount} participant${selectedCount === 1 ? '' : 's'} selected`}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || selectedCount === 0}
              onClick={() => void addSelected(false)}
            >
              Add & add another
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || selectedCount === 0}
              data-testid="eval-add-column-confirm"
              onClick={() => void addSelected(true)}
            >
              <PlusIcon />
              {saving
                ? 'Adding…'
                : `Add ${selectedCount} participant${selectedCount === 1 ? '' : 's'}`.trim()}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
