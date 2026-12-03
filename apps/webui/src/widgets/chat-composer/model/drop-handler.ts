import type { DraggedEntity } from '@/shared/lib/entity-ref-drag';
import { parseEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { parseFileRefDrag } from '@/shared/lib/file-ref-drag';
import { toast } from '@/shared/ui/toast';
import type { FileChipInput } from '../ui/file-suggestion-menu';
import {
  type ComposerDropPrompt,
  captureComposerDrop,
  linksFromPrompt,
  promptLinksReady,
  refDropPrompt,
} from './drop-prompt';

export interface ComposerDropEditor {
  posAtPoint(x: number, y: number): number | null;
  insertEntity(entity: DraggedEntity, at?: number | null): void;
  insertFileLinks(links: FileChipInput[], at?: number | null): void;
}

export function handleComposerDropEvent({
  event,
  editor,
  setDropPrompt,
}: {
  event: React.DragEvent<HTMLDivElement>;
  editor: ComposerDropEditor | null;
  setDropPrompt: (prompt: ComposerDropPrompt | null) => void;
}): void {
  event.preventDefault();
  const dataTransfer = event.dataTransfer;
  const at = editor?.posAtPoint(event.clientX, event.clientY) ?? null;
  const entity = parseEntityRefDrag(dataTransfer);
  if (entity) {
    editor?.insertEntity(entity, at);
    return;
  }
  const drag = parseFileRefDrag(dataTransfer);
  if (drag) {
    setDropPrompt(refDropPrompt(drag, at));
    return;
  }
  if (!dataTransfer.types.includes('Files')) {
    return;
  }
  const prompt = captureComposerDrop(dataTransfer, at);
  if (!prompt) {
    return;
  }
  if (prompt.onlyDirectories) {
    if (!promptLinksReady(prompt)) {
      toast.add({ title: 'Path unavailable' });
      return;
    }
    editor?.insertFileLinks(linksFromPrompt(prompt), prompt.at);
    return;
  }
  setDropPrompt(prompt);
}
