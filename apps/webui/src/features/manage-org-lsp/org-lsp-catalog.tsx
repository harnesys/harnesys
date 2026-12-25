import type { LspCatalogEntry, LspServerRole } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, Loader2Icon, PlusIcon } from 'lucide-react';
import { ensureOrgLspServer, orgLspQueryKey } from '@/shared/api/org-lsp';
import { Button } from '@/shared/ui/button';
import {
  Row,
  RowChip,
  RowField,
  RowHeader,
  RowList,
  RowSection,
} from '@/shared/ui/capability-rows';
import { SettingsEmpty } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

const ROLES: LspServerRole[] = ['intelligence', 'lint'];

const ROLE_HEADERS: Record<
  LspServerRole,
  { label: string; description: string; emptyTitle: string }
> = {
  intelligence: {
    label: 'Language servers',
    description: 'Diagnostics, hover, and navigation for the editor and the agent lsp tool.',
    emptyTitle: 'Every language server is added',
  },
  lint: {
    label: 'Linters',
    description: 'Diagnostics and fixes from project linters.',
    emptyTitle: 'Every linter is added',
  },
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function commandLine(entry: LspCatalogEntry): string {
  return [entry.command, ...(entry.args ?? [])].filter(Boolean).join(' ');
}

function extensionList(entry: LspCatalogEntry): string {
  const extensions = Object.keys(entry.extensionToLanguage);
  return extensions.length > 0 ? extensions.join(', ') : 'no extensions';
}

function roleLabel(role: LspServerRole): string {
  return role === 'lint' ? 'Linter' : 'Language server';
}

export function OrgLspCatalog({ orgId, catalog }: { orgId: string; catalog: LspCatalogEntry[] }) {
  const queryClient = useQueryClient();
  const available = catalog.filter((entry) => !entry.installed);
  const add = useMutation({
    mutationFn: (entry: LspCatalogEntry) =>
      ensureOrgLspServer(orgId, {
        serverId: entry.serverId,
        command: entry.command,
        args: entry.args,
        extensionToLanguage: entry.extensionToLanguage,
        configured: false,
        binaryOk: entry.binaryOk,
        role: entry.role,
        installable: entry.installable,
      }),
    onSuccess: (result, entry) => {
      queryClient.setQueryData(orgLspQueryKey(orgId), result);
      if (entry.binaryOk) {
        toast.add({
          title: `Server ${entry.serverId} added`,
          description: 'Command is on PATH — it starts on first use.',
        });
      } else if (entry.installable) {
        toast.add({
          title: `Server ${entry.serverId} installed`,
          description: 'The language server is ready for editor diagnostics.',
        });
      } else {
        toast.add({
          title: `Server ${entry.serverId} added`,
          description: `Install it first: ${entry.install}`,
        });
      }
    },
    onError: (error, entry) => {
      void queryClient.invalidateQueries({ queryKey: orgLspQueryKey(orgId) });
      toast.add({
        title: entry.binaryOk || !entry.installable ? 'Add failed' : 'Install failed',
        description: errorMessage(error),
      });
    },
  });
  return (
    <section className="flex w-full flex-col gap-4" data-testid="org-lsp-catalog">
      {ROLES.map((role) => {
        const all = available.filter((entry) => entry.role === role);
        const hasAnyInRole = catalog.some((entry) => entry.role === role);
        if (!hasAnyInRole) {
          return null;
        }
        const header = ROLE_HEADERS[role];
        return (
          <div key={role} className="flex flex-col gap-1" data-testid={`lsp-catalog-${role}`}>
            <RowHeader label={header.label} count={all.length} description={header.description} />
            {all.length === 0 ? (
              <SettingsEmpty
                title={header.emptyTitle}
                description="New catalog entries ship with app updates."
              />
            ) : (
              <RowList testId={`org-lsp-catalog-list-${role}`}>
                {all.map((entry) => {
                  const pending = add.isPending && add.variables?.serverId === entry.serverId;
                  return (
                    <Row
                      key={entry.serverId}
                      testId={`lsp-catalog-${entry.serverId}`}
                      title={entry.label}
                      mono={false}
                      summary={entry.description}
                      status={
                        entry.binaryOk
                          ? { tone: 'off', label: 'Ready' }
                          : { tone: 'wait', label: 'Not installed' }
                      }
                      chips={
                        <RowChip tone={entry.role === 'lint' ? 'info' : 'accent'}>
                          {roleLabel(entry.role)}
                        </RowChip>
                      }
                      alwaysShowActions
                      actions={
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={add.isPending}
                          onClick={() => add.mutate(entry)}
                        >
                          <AddIcon entry={entry} pending={pending} />
                          {addLabel(entry, pending)}
                        </Button>
                      }
                    >
                      <RowSection label="Details">
                        <RowField label="Role" value={roleLabel(entry.role)} />
                        <RowField label="Server" value={entry.serverId} />
                        <RowField label="Extensions" value={extensionList(entry)} />
                        <RowField label="Command" value={commandLine(entry)} />
                        <RowField label="Install" value={entry.install} />
                      </RowSection>
                    </Row>
                  );
                })}
              </RowList>
            )}
          </div>
        );
      })}
    </section>
  );
}

function AddIcon({ entry, pending }: { entry: LspCatalogEntry; pending: boolean }) {
  if (pending) {
    return <Loader2Icon className="animate-spin" />;
  }
  return !entry.binaryOk && entry.installable ? <DownloadIcon /> : <PlusIcon />;
}

function addLabel(entry: LspCatalogEntry, pending: boolean): string {
  if (pending) {
    return !entry.binaryOk && entry.installable ? 'Installing…' : 'Adding…';
  }
  return !entry.binaryOk && entry.installable ? 'Add & install' : 'Add';
}
