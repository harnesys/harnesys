import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { type IdeTab, useIdeStore } from '@/features/ide';
import { createExternalPreview } from '@/shared/api/previews';

export function previewExternalQueryKey(orgId: string | null, url: string | null) {
  return ['preview-external', orgId, url] as const;
}

export function usePreviewExternalProxy(orgId: string | null, url: string | null) {
  return useQuery({
    queryKey: previewExternalQueryKey(orgId, url),
    queryFn: () => {
      if (!orgId || !url) {
        throw new Error('Preview organization and website URL are required');
      }
      return createExternalPreview(orgId, { url });
    },
    enabled: Boolean(orgId && url),
    retry: 0,
    staleTime: 30_000,
  });
}

export function externalPreviewErrorMessage(error: Error): string {
  const reason = error.message.trim();
  const hint = 'Check the website URL, then try again.';
  return reason ? `${reason} ${hint}` : hint;
}

export function usePreviewExternalOpen({
  tab,
  orgId,
  initialUrl,
}: {
  tab: IdeTab;
  orgId: string | null;
  initialUrl: string | null;
}) {
  const [url, setUrl] = useState(() => initialUrl ?? '');
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (input: string) => {
      if (!orgId) {
        throw new Error('Organization context is unavailable for this preview.');
      }
      return createExternalPreview(orgId, { url: input });
    },
    onSuccess: (session, input) => {
      const store = useIdeStore.getState();
      store.setPreviewUrl(tab.id, session.externalUrl ?? input);
      store.setPreviewLocation(tab.id, session.path ?? '/', session.name);
      setError(null);
    },
    onError: (failure) => {
      setError(failure instanceof Error ? failure.message : 'Could not open the website.');
    },
  });
  const changeUrl = (value: string) => {
    setUrl(value);
    if (error) {
      setError(null);
    }
  };
  const open = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setError('Enter a website address.');
      return;
    }
    if (!orgId) {
      setError('Organization context is unavailable for this preview.');
      return;
    }
    setError(null);
    mutation.mutate(trimmed);
  };
  return { url, changeUrl, error, loading: mutation.isPending, open };
}
