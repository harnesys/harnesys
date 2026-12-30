import { useEffect, useRef, useState } from 'react';
import { enhancePrompt } from '@/shared/api/prompt-enhance';
import { toast } from '@/shared/ui/toast';

export interface PromptEnhanceEditor {
  getPayload(): { text: string };
  replacePlainText(text: string): void;
}

interface ActiveEnhance {
  controller: AbortController;
  original: string;
}

export function useComposerEnhance(
  orgId: string,
  editorRef: { current: PromptEnhanceEditor | null },
) {
  const [enhancing, setEnhancing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef<ActiveEnhance | null>(null);
  const cancelRef = useRef<() => void>(() => {});

  useEffect(
    () => () => {
      activeRef.current?.controller.abort();
      activeRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!enhancing) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      cancelRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enhancing]);

  function fail(active: ActiveEnhance, message: string): void {
    activeRef.current = null;
    editorRef.current?.replacePlainText(active.original);
    setEnhancing(false);
    setError(message);
    toast.add({ type: 'error', title: 'Prompt enhancement failed', description: message });
  }

  function cancel(): void {
    const active = activeRef.current;
    if (!active) {
      return;
    }
    activeRef.current = null;
    active.controller.abort();
    editorRef.current?.replacePlainText(active.original);
    setEnhancing(false);
  }

  function enhance(): void {
    const original = editorRef.current?.getPayload().text ?? '';
    if (!orgId || !original.trim() || activeRef.current) {
      return;
    }
    setError(null);
    const controller = new AbortController();
    const active: ActiveEnhance = { controller, original };
    activeRef.current = active;
    setEnhancing(true);
    let accumulated = '';
    void enhancePrompt(
      orgId,
      original,
      (delta) => {
        if (controller.signal.aborted || activeRef.current !== active) {
          return;
        }
        accumulated += delta;
        // Keep the original draft visible until the model actually streams new text.
        if (accumulated.trim().length > 0) {
          editorRef.current?.replacePlainText(accumulated);
        }
      },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted || activeRef.current !== active) {
          return;
        }
        const next = result.prompt.trim();
        if (!next) {
          fail(active, 'The model returned an empty prompt.');
          return;
        }
        activeRef.current = null;
        editorRef.current?.replacePlainText(next);
        setEnhancing(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || activeRef.current !== active) {
          return;
        }
        fail(active, err instanceof Error ? err.message : 'Unknown error');
      });
  }

  function clearError(): void {
    setError(null);
  }

  cancelRef.current = cancel;

  return { enhancing, error, enhance, cancel, clearError };
}
