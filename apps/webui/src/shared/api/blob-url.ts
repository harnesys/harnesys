import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

interface BlobUrlState {
  url: string | null;
  error: string | null;
}

const BLOB_GC_MS = 5 * 60_000;

export function useAuthedBlobUrl(
  load: ((signal: AbortSignal) => Promise<Blob>) | null,
  reloadKey: string | number = '',
): BlobUrlState {
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const query = useQuery({
    queryKey: ['authed-blob', reloadKey],
    queryFn: ({ signal }) => {
      const loader = loadRef.current;
      if (!loader) {
        throw new Error('no attachment loader');
      }
      return loader(signal);
    },
    enabled: load !== null,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: BLOB_GC_MS,
    retry: false,
  });
  const blob = query.data;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);
  return {
    url,
    error: errorOf(query.error),
  };
}

function errorOf(error: unknown): string | null {
  if (!error) {
    return null;
  }
  return error instanceof Error ? error.message : 'load failed';
}
