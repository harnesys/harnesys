import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { subscribeSessionDead, subscribeSessionReset } from '@/shared/api/session';
import { hydrateSourceTreeCache } from '@/shared/api/source-tree-cache';
import { setActiveQueryClient } from '@/shared/lib/query-client';
import { toast } from '@/shared/ui/toast';
export function QueryProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 30000, retry: 0, refetchOnWindowFocus: false },
      },
      mutationCache: new MutationCache({
        onError: (error) => {
          toast.add({
            type: 'error',
            title: error instanceof Error ? error.message : 'Request failed',
          });
        },
      }),
    });
    setActiveQueryClient(client);
    hydrateSourceTreeCache(client);
    return client;
  });
  useEffect(() => {
    const clear = () => {
      queryClient.clear();
    };
    const unsubDead = subscribeSessionDead(clear);
    const unsubReset = subscribeSessionReset(clear);
    return () => {
      unsubDead();
      unsubReset();
    };
  }, [queryClient]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
