import type {
  AgentBundle,
  AgentBundleAgent,
  AgentBundleAnalysis,
  AgentBundleMcpServer,
  ImportAgentBundleResponse,
} from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { BotIcon, DownloadIcon, ShieldAlertIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { refreshOrgAgents } from '@/features/manage-agent/model/create-agent';
import {
  analyzeAgentBundle,
  importAgentBundle,
  orgActorsQueryKey,
  orgDepartmentsQueryKey,
} from '@/shared/api';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { AgentBundleDependencyList } from './agent-bundle-dependency-list';

interface AgentBundleImportDialogData {
  orgId: string;
  bundle: AgentBundle;
}

export function openAgentBundleImportDialog(
  orgId: string,
  bundle: AgentBundle,
): Promise<ImportAgentBundleResponse | null> {
  return dialog.open<ImportAgentBundleResponse | null, AgentBundleImportDialogData>(
    AgentBundleImportDialog,
    {
      title: 'Import agent bundle',
      description: `${bundle.agent.name} · ${countAgents(bundle.agent)} agent${countAgents(bundle.agent) === 1 ? '' : 's'}`,
      className: 'sm:max-h-[86vh] sm:max-w-2xl',
      testId: 'agent-bundle-import-dialog',
      data: { orgId, bundle },
    },
  );
}

function AgentBundleImportDialog({
  onResolve,
  data,
}: DialogComponentProps<ImportAgentBundleResponse | null, AgentBundleImportDialogData>) {
  const queryClient = useQueryClient();
  const orgId = data?.orgId ?? '';
  const bundle = data?.bundle;
  const [name, setName] = useState(bundle?.agent.name ?? '');
  const [analysis, setAnalysis] = useState<AgentBundleAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(true);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function refreshAnalysis(targetBundle: AgentBundle): Promise<void> {
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      setAnalysis(await analyzeAgentBundle(orgId, targetBundle));
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : 'Could not analyze the bundle');
    } finally {
      setAnalyzing(false);
    }
  }

  useEffect(() => {
    if (!orgId || !bundle) {
      return;
    }
    let active = true;
    setAnalyzing(true);
    setAnalysisError(null);
    void analyzeAgentBundle(orgId, bundle)
      .then((result) => {
        if (active) {
          setAnalysis(result);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAnalysisError(error instanceof Error ? error.message : 'Could not analyze the bundle');
        }
      })
      .finally(() => {
        if (active) {
          setAnalyzing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [orgId, bundle]);

  if (!bundle) {
    return null;
  }

  const submit = async () => {
    if (!orgId || submitting || name.trim().length === 0) {
      return;
    }
    setSubmitting(true);
    try {
      const result = await importAgentBundle(orgId, {
        bundle,
        name: name.trim(),
        options: { installBundledSkills: true },
      });
      await refreshOrgAgents(orgId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: orgDepartmentsQueryKey(orgId) }),
      ]);
      const remaining = result.dependencies.filter((dep) => dep.status === 'missing');
      toast.add({
        title: `Agent ${name.trim()} imported`,
        description:
          remaining.length > 0
            ? `${result.agents.length} agent(s) created · ${remaining.length} dependency(ies) still missing`
            : `${result.agents.length} agent(s) created · ${result.installedSkills.length} skill(s) installed`,
      });
      onResolve?.(result);
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Agent import failed',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[10px]">
            <BotIcon data-icon="inline-start" />
            {countAgents(bundle.agent)} agent{countAgents(bundle.agent) === 1 ? '' : 's'}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px]">
            {bundle.skills.length} bundled skill{bundle.skills.length === 1 ? '' : 's'}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px]">
            {bundle.mcpServers.length} MCP definition{bundle.mcpServers.length === 1 ? '' : 's'}
          </Badge>
          {bundle.source?.appVersion ? (
            <span className="font-mono text-[10px] text-muted-foreground">
              exported from v{bundle.source.appVersion}
            </span>
          ) : null}
        </div>
        <Field>
          <FieldLabel htmlFor="bundle-agent-name">Root agent name</FieldLabel>
          <Input
            id="bundle-agent-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            data-testid="bundle-agent-name"
          />
        </Field>
        {bundle.mcpServers.some((server) => hasInlineSecret(server)) ? (
          <p className="flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-warning text-xs">
            <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" />
            The bundle includes MCP server connection fields. Review env values and headers before
            adding servers; prefer vault placeholders like secret:NAME.
          </p>
        ) : null}
        {analyzing ? (
          <div className="flex items-center gap-2 px-1 py-4 text-muted-foreground text-xs">
            <Spinner className="size-4" />
            Checking skills, MCP servers and other dependencies…
          </div>
        ) : null}
        {analysisError ? (
          <div className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-destructive text-xs">
            <p>{analysisError}</p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                void refreshAnalysis(bundle);
              }}
            >
              Retry
            </Button>
          </div>
        ) : null}
        {analysis && !analyzing ? (
          <>
            <p className="text-muted-foreground text-xs leading-relaxed">
              The archive carries the full agent configuration, hooks, modes, subagents and bundled
              skills. Install or provide anything marked missing for identical behavior.
            </p>
            <AgentBundleDependencyList
              orgId={orgId}
              dependencies={analysis.dependencies}
              warnings={analysis.warnings}
              onChanged={() => refreshAnalysis(bundle)}
            />
          </>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          type="button"
          data-testid="agent-bundle-import-submit"
          disabled={analyzing || submitting || name.trim().length === 0 || analysis === null}
          onClick={() => {
            void submit();
          }}
        >
          <DownloadIcon data-icon="inline-start" />
          {submitting ? 'Importing…' : 'Create agent'}
        </Button>
      </DialogFooter>
    </div>
  );
}

function countAgents(node: AgentBundleAgent): number {
  return 1 + node.subagents.reduce((sum, child) => sum + countAgents(child), 0);
}

function hasInlineSecret(server: AgentBundleMcpServer): boolean {
  const values = [...Object.values(server.env ?? {}), ...Object.values(server.headers ?? {})];
  return values.some((value) => !value.includes('${'));
}
