import { useRef, useState } from 'react';
import { type GitCheckoutScope, getGitHeadMessage } from '@/shared/api/git';
import { toast } from '@/shared/ui/toast';
import { useCommitDraftStore } from './commit-draft.store';

interface UseAmendHeadOptions {
  projectId: string;
  scope?: GitCheckoutScope;
  draftKey?: string;
  headSha: string | null;
  message: string;
  onChangeMessage: (value: string) => void;
}

export function useAmendHead({
  projectId,
  scope,
  draftKey = projectId,
  headSha,
  message,
  onChangeMessage,
}: UseAmendHeadOptions) {
  const [amend, setAmend] = useState(false);
  const [amendPending, setAmendPending] = useState(false);
  const [headMessage, setHeadMessage] = useState<string | null>(null);
  const requestRef = useRef(0);
  const baselineRef = useRef<string | null>(null);

  const reset = () => {
    requestRef.current += 1;
    setAmend(false);
    setAmendPending(false);
    setHeadMessage(null);
    baselineRef.current = null;
  };

  const handleAmendChange = (value: boolean) => {
    const requestId = ++requestRef.current;
    if (!value) {
      setAmend(false);
      setAmendPending(false);
      const draft = useCommitDraftStore.getState().messages[draftKey] ?? '';
      if (baselineRef.current !== null && headMessage !== null && draft === headMessage) {
        onChangeMessage(baselineRef.current);
      }
      baselineRef.current = null;
      setHeadMessage(null);
      return;
    }
    if (!headSha) {
      return;
    }
    baselineRef.current = message;
    setAmend(true);
    setHeadMessage(null);
    setAmendPending(true);
    void getGitHeadMessage(projectId, scope)
      .then((head) => {
        if (requestId !== requestRef.current) {
          return;
        }
        if (!head) {
          return;
        }
        const draft = useCommitDraftStore.getState().messages[draftKey] ?? '';
        if (draft === baselineRef.current) {
          onChangeMessage(head.message);
        }
        setHeadMessage(head.message);
      })
      .catch((err: unknown) => {
        if (requestId !== requestRef.current) {
          return;
        }
        toast.add({
          title: 'Could not load HEAD commit message',
          description: err instanceof Error ? err.message : 'Request failed',
        });
      })
      .finally(() => {
        if (requestId === requestRef.current) {
          setAmendPending(false);
        }
      });
  };

  return {
    amend,
    amendPending,
    headMessage,
    handleAmendChange,
    resetAmend: reset,
  };
}
