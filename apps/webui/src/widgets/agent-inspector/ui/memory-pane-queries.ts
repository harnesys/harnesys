import type { MemoryRecord, PinRecord, SemanticScope } from '@harnesys/studio-shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { Agent } from '@/entities/agent';
import {
  confirmDeletePin,
  confirmDeleteSemantic,
  openAddPinDialog,
  openAddSemanticDialog,
  openEditPinDialog,
  openEditSemanticDialog,
  type PinDraft,
  type SemanticDraft,
  useMemoryIndexStore,
} from '@/features/manage-agent-memory';
import {
  agentPinsQuery,
  agentPinsQueryKey,
  agentSemanticQuery,
  deleteAgentPin,
  deleteAgentSemantic,
  memoryStatusQuery,
  memoryStatusQueryKey,
  reindexAgentSemantic,
  upsertAgentPin,
  upsertAgentSemantic,
  watchMemoryFacts,
} from '@/shared/api';
import { toast } from '@/shared/ui/toast';

export function useAgentPins(input: {
  agent: Agent;
  projectId: string | null;
  streaming: boolean;
}) {
  const { agent, projectId, streaming } = input;
  const queryClient = useQueryClient();
  const wasStreaming = useRef(streaming);
  const query = useQuery({
    ...agentPinsQuery(projectId ?? '', agent.id),
    enabled: Boolean(projectId),
  });

  useEffect(() => {
    if (wasStreaming.current && !streaming && projectId) {
      void queryClient.invalidateQueries({ queryKey: agentPinsQueryKey(projectId, agent.id) });
    }
    wasStreaming.current = streaming;
  }, [streaming, projectId, agent.id, queryClient]);

  async function invalidate() {
    if (!projectId) {
      return;
    }
    await queryClient.invalidateQueries({ queryKey: agentPinsQueryKey(projectId, agent.id) });
  }

  const upsert = useMutation({
    mutationFn: (draft: PinDraft) => {
      if (!projectId) {
        throw new Error('No project');
      }
      return upsertAgentPin(projectId, agent.id, draft.key, { text: draft.text });
    },
    onSuccess: async (pin) => {
      await invalidate();
      toast.add({ title: 'Pin saved', description: pin.key });
    },
  });
  const removeMutation = useMutation({
    mutationFn: (key: string) => {
      if (!projectId) {
        throw new Error('No project');
      }
      return deleteAgentPin(projectId, agent.id, key);
    },
    onSuccess: async (_result, key) => {
      await invalidate();
      toast.add({ title: 'Pin deleted', description: key });
    },
  });

  function add() {
    void openAddPinDialog().then((draft) => {
      if (draft) {
        upsert.mutate(draft);
      }
    });
  }

  function edit(pin: PinRecord) {
    void openEditPinDialog(pin).then((draft) => {
      if (draft) {
        upsert.mutate(draft);
      }
    });
  }

  function remove(key: string) {
    void confirmDeletePin(key).then((confirmed) => {
      if (confirmed) {
        removeMutation.mutate(key);
      }
    });
  }

  return {
    pins: query.data ?? [],
    isPending: query.isPending,
    busy: upsert.isPending || removeMutation.isPending,
    add,
    edit,
    remove,
  };
}

export function useAgentSemantic(input: {
  agent: Agent;
  projectId: string | null;
  orgId: string | null;
  threadId: string | null;
  streaming: boolean;
}) {
  const { agent, projectId, orgId, threadId, streaming } = input;
  const queryClient = useQueryClient();
  const watchScope = orgId ?? projectId;
  const wasStreaming = useRef(streaming);
  const query = useQuery({
    ...agentSemanticQuery(projectId ?? '', agent.id, {
      ...(threadId ? { threadId } : {}),
    }),
    enabled: Boolean(projectId),
  });
  const status = useQuery({
    ...memoryStatusQuery(projectId ?? ''),
    enabled: Boolean(projectId),
  });
  const indexingProgress = useMemoryIndexStore((state) =>
    projectId ? state.progress[`${projectId}:${agent.name}`] : undefined,
  );
  const embedModel = status.data?.embedding?.model ?? null;

  useEffect(() => {
    if (wasStreaming.current && !streaming && projectId) {
      void queryClient.invalidateQueries({
        queryKey: ['projects', projectId, 'agents', agent.id, 'semantic'],
      });
    }
    wasStreaming.current = streaming;
  }, [streaming, projectId, agent.id, queryClient]);

  useEffect(() => {
    if (!projectId || !watchScope) {
      return;
    }
    return watchMemoryFacts(watchScope, (frame) => {
      if (frame.agentName !== agent.name) {
        return;
      }
      useMemoryIndexStore
        .getState()
        .setProgress(
          projectId,
          agent.name,
          frame.phase === 'progress'
            ? { done: frame.done ?? 0, total: frame.total ?? 0, failed: frame.failed ?? 0 }
            : null,
        );
      if (frame.phase === 'done') {
        void queryClient.invalidateQueries({
          queryKey: ['projects', projectId, 'agents', agent.id, 'semantic'],
        });
        void queryClient.invalidateQueries({ queryKey: memoryStatusQueryKey(projectId) });
      }
    });
  }, [projectId, agent.id, agent.name, queryClient, watchScope]);

  async function invalidate() {
    if (!projectId) {
      return;
    }
    await queryClient.invalidateQueries({
      queryKey: ['projects', projectId, 'agents', agent.id, 'semantic'],
    });
  }

  const saveMutation = useMutation({
    mutationFn: async (draft: SemanticDraft) => {
      if (!projectId) {
        throw new Error('No project');
      }
      const resolvedThreadId = draft.threadId ?? threadId;
      if (draft.scope === 'session' && !resolvedThreadId) {
        throw new Error('Select a thread for session memory');
      }
      if (draft.id) {
        await deleteAgentSemantic(projectId, agent.id, draft.id);
      }
      return upsertAgentSemantic(projectId, agent.id, {
        scope: draft.scope,
        text: draft.text,
        ...(draft.key ? { key: draft.key } : {}),
        ...(draft.scope === 'session' && resolvedThreadId ? { threadId: resolvedThreadId } : {}),
      });
    },
    onSuccess: async (row) => {
      await invalidate();
      toast.add({ title: 'Memory saved', description: row.key ?? row.scope });
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => {
      if (!projectId) {
        throw new Error('No project');
      }
      return deleteAgentSemantic(projectId, agent.id, id);
    },
    onSuccess: async () => {
      await invalidate();
      toast.add({ title: 'Memory deleted' });
    },
  });
  const reindexMutation = useMutation({
    mutationFn: (id: string) => {
      if (!projectId) {
        throw new Error('No project');
      }
      return reindexAgentSemantic(projectId, agent.id, id);
    },
    onSuccess: async () => {
      await invalidate();
      await queryClient.invalidateQueries({ queryKey: memoryStatusQueryKey(projectId ?? '') });
    },
  });

  function add(scope: SemanticScope) {
    void openAddSemanticDialog(scope).then((draft) => {
      if (draft) {
        saveMutation.mutate(draft);
      }
    });
  }

  function edit(row: MemoryRecord) {
    void openEditSemanticDialog(row).then((draft) => {
      if (draft) {
        saveMutation.mutate(draft);
      }
    });
  }

  function remove(row: MemoryRecord) {
    const title = row.key ?? row.id.slice(0, 8);
    void confirmDeleteSemantic(title).then((confirmed) => {
      if (confirmed) {
        removeMutation.mutate(row.id);
      }
    });
  }

  function reindex(id: string) {
    reindexMutation.mutate(id);
  }

  return {
    rows: query.data ?? [],
    isPending: query.isPending,
    busy: saveMutation.isPending || removeMutation.isPending || reindexMutation.isPending,
    reindexPendingId: reindexMutation.isPending ? reindexMutation.variables : undefined,
    indexingProgress,
    embedModel,
    add,
    edit,
    remove,
    reindex,
  };
}
