import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useActiveOrgStore } from '@/entities/org-machine';
import { setCurrentOrgId } from '@/shared/api/active-org';
import type { MachineOrgEntry } from '@/shared/api/orgs';
import { subscribeSessionDead, subscribeSessionReset } from '@/shared/api/session';

interface OrgContextValue {
  ready: boolean;
  orgs: MachineOrgEntry[];
  activeOrgId: string | null;
  resetVersion: number;
  setReady: (ready: boolean) => void;
  setOrgs: (orgs: MachineOrgEntry[]) => void;
  setActiveOrgId: (orgId: string | null) => void;
  upsertOrg: (entry: MachineOrgEntry) => void;
  reset: () => void;
}

const OrgContext = createContext<OrgContextValue | undefined>(undefined);

export function OrgProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<MachineOrgEntry[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [resetVersion, setResetVersion] = useState(0);

  const upsertOrg = useCallback((entry: MachineOrgEntry) => {
    setOrgs((current) => {
      const index = current.findIndex((row) => row.orgId === entry.orgId);
      if (index === -1) {
        return [...current, entry];
      }
      const next = [...current];
      next[index] = entry;
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    setReady(false);
    setOrgs([]);
    setActiveOrgId(null);
    setCurrentOrgId(null);
    setResetVersion((version) => version + 1);
    useActiveOrgStore.setState({ orgs: [], orgId: null, ready: false });
  }, []);

  useEffect(() => {
    const unsubDead = subscribeSessionDead(reset);
    const unsubReset = subscribeSessionReset(reset);
    return () => {
      unsubDead();
      unsubReset();
    };
  }, [reset]);

  const value = useMemo(
    () => ({
      ready,
      orgs,
      activeOrgId,
      resetVersion,
      setReady,
      setOrgs,
      setActiveOrgId,
      upsertOrg,
      reset,
    }),
    [ready, orgs, activeOrgId, resetVersion, upsertOrg, reset],
  );

  useEffect(() => {
    useActiveOrgStore.setState({ orgs, orgId: activeOrgId, ready });
  }, [orgs, activeOrgId, ready]);
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrgStore() {
  const context = useContext(OrgContext);
  if (!context) {
    throw new Error('useOrgStore must be used within OrgProvider');
  }
  return context;
}
