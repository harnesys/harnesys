import type { HostView } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { checkHost, hostsQueryKey } from '@/shared/api/hosts';

const CHECK_TIMEOUT_MS = 6000;
const FRESH_CHECK_MS = 60_000;
const CONCURRENCY = 4;

export function useCheckAllHosts(orgId: string, hosts: HostView[]) {
  const queryClient = useQueryClient();
  const started = useRef(false);
  const checked = useRef(new Set<string>());

  useEffect(() => {
    if (started.current) {
      return;
    }
    const targets: HostView[] = [];
    for (const host of hosts) {
      const connection = host.connection;
      if (!connection || host.kind === 'local' || checked.current.has(connection.id)) {
        continue;
      }
      const checkedAt = connection.status.checkedAt
        ? Date.parse(connection.status.checkedAt)
        : Number.NaN;
      if (Number.isFinite(checkedAt) && Date.now() - checkedAt < FRESH_CHECK_MS) {
        checked.current.add(connection.id);
        continue;
      }
      targets.push(host);
    }
    if (targets.length === 0) {
      return;
    }
    started.current = true;
    const queue = [...targets];
    const run = async () => {
      while (queue.length > 0) {
        const host = queue.shift();
        const connection = host?.connection;
        if (!connection) {
          continue;
        }
        checked.current.add(connection.id);
        try {
          await checkHost(orgId, connection.id, AbortSignal.timeout(CHECK_TIMEOUT_MS));
        } catch {
          checked.current.add(connection.id);
        } finally {
          void queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
        }
      }
    };
    void Promise.all(Array.from({ length: CONCURRENCY }, run));
  }, [hosts, orgId, queryClient]);
}
