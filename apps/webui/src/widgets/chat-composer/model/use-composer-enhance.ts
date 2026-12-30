import { useEffect, useRef, useState } from 'react';
import { enhancePrompt } from '@/shared/api/prompt-enhance';
import { toast } from '@/shared/ui/toast';

export interface PromptEnhanceEditor {
  getPayload(): { text: string };
  replacePlainText(text: string): void;
}

export function useComposerEnhance(
  orgId: string,
  editorRef: { current: PromptEnhanceEditor | null },
) {
  const [enhancing, setEnhancing] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  function enhance(): void {
    const original = editorRef.current?.getPayload().text ?? '';
    if (!orgId || !original.trim() || enhancing) {
      return;
    }
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    setEnhancing(true);
    let accumulated = '';
    editorRef.current?.replacePlainText('');
    void enhancePrompt(
      orgId,
      original,
      (delta) => {
        accumulated += delta;
        editorRef.current?.replacePlainText(accumulated);
      },
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          editorRef.current?.replacePlainText(result.prompt);
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        editorRef.current?.replacePlainText(original);
        toast.add({
          title: 'Prompt enhancement failed',
          description: error instanceof Error ? error.message : 'Unknown error',
        });
      })
      .finally(() => {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setEnhancing(false);
        }
      });
  }

  return { enhancing, enhance };
}
