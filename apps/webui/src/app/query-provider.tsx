import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { hydrateSourceTreeCache } from '@/shared/api/source-tree-cache';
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
    hydrateSourceTreeCache(client);
    return client;
  });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
