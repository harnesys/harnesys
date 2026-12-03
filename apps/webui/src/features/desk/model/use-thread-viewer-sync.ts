import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useThreadStore } from '@/entities/thread';
import { myActorQuery } from '@/shared/api';

export function useThreadViewerSync(orgId: string | null): void {
  const myActor = useQuery({ ...myActorQuery(orgId ?? ''), enabled: Boolean(orgId) });
  useEffect(() => {
    useThreadStore.getState().setViewerActorId(myActor.data?.id ?? null);
  }, [myActor.data?.id]);
}
