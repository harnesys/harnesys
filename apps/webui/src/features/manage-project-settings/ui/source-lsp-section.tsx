import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getActiveOrgId } from '@/shared/api/active-org';
import { putSourceLsp, sourceLspQuery, sourceLspQueryKey } from '@/shared/api/org-lsp';
import { useOrgId } from '@/shared/config/location';
import { SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';

export function SourceLspSection({ projectId }: { projectId: string }) {
  const orgId = useOrgId() ?? getActiveOrgId() ?? '';
  const queryClient = useQueryClient();
  const lspQuery = useQuery(sourceLspQuery(orgId, projectId));
  const [raw, setRaw] = useState('{}');

  useEffect(() => {
    if (lspQuery.data) {
      setRaw(JSON.stringify(lspQuery.data.raw ?? {}, null, 2));
    }
  }, [lspQuery.data]);

  const savedRaw = lspQuery.data ? JSON.stringify(lspQuery.data.raw ?? {}, null, 2) : '';

  const save = useMutation({
    mutationFn: () => {
      const parsed: unknown = JSON.parse(raw);
      return putSourceLsp(orgId, projectId, parsed);
    },
    onSuccess: (result) => {
      queryClient.setQueryData(sourceLspQueryKey(orgId, projectId), result);
      setRaw(JSON.stringify(result.raw ?? {}, null, 2));
      toast.add({ title: 'Source LSP override saved' });
    },
    onError: (error) => {
      toast.add({
        title: 'LSP save failed',
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    },
  });

  if (!orgId) {
    return null;
  }

  return (
    <SettingsSection
      label="LSP override"
      description="Optional per-source language server override stored in org.db (not a sidecar file). Server entries here override organization lsp.json entries with the same id and add servers for this source."
      actions={
        <SettingsSave
          dirty={raw !== savedRaw}
          pending={save.isPending}
          onSave={() => save.mutate()}
          onDiscard={() => setRaw(savedRaw)}
          testId="source-lsp-save"
        />
      }
      testId="source-lsp-section"
    >
      <Textarea
        aria-label="Source LSP override JSON"
        className="min-h-28 font-mono text-xs"
        value={raw}
        onChange={(event) => setRaw(event.target.value)}
        disabled={lspQuery.isPending}
      />
    </SettingsSection>
  );
}
