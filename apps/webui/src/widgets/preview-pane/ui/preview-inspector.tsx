import { usePreviewConsole } from '../model/use-preview-console';
import { PreviewConsolePanel } from './preview-console-panel';

export function PreviewInspector({ tabId, width }: { tabId: string; width?: number }) {
  const previewConsole = usePreviewConsole(tabId);
  return (
    <aside
      className="flex h-svh w-full shrink-0 flex-col self-stretch bg-background"
      style={width === undefined ? undefined : { width }}
      data-testid="preview-inspector"
    >
      <PreviewConsolePanel
        logs={previewConsole.logs}
        onEvaluate={previewConsole.evaluate}
        onClear={previewConsole.clear}
      />
    </aside>
  );
}
