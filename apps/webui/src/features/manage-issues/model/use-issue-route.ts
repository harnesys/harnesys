import { useEffect, useRef, useState } from 'react';
import { getIssueRoute } from '@/shared/api';
import type { IssueRouteResponse } from '@/shared/api/issue-route';

export interface IssueRouteState {
  route: IssueRouteResponse | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useIssueRoute(orgId: string, issueId: string | null): IssueRouteState {
  const [route, setRoute] = useState<IssueRouteResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(issueId));
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const lastKey = useRef('');

  useEffect(() => {
    const key = `${orgId}:${issueId ?? ''}:${nonce}`;
    if (key === lastKey.current) {
      return;
    }
    lastKey.current = key;
    if (!orgId || !issueId) {
      setRoute(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    getIssueRoute(orgId, issueId)
      .then((res) => {
        if (active) {
          setRoute(res);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load route');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [orgId, issueId, nonce]);

  return { route, loading, error, reload: () => setNonce((value) => value + 1) };
}
