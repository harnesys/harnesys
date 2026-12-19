import { AlertTriangleIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';

export function ConflictBanner({
  reloading,
  busy,
  onReload,
  onSaveCopy,
  onDownloadDraft,
}: {
  reloading: boolean;
  busy: boolean;
  onReload: () => void;
  onSaveCopy: () => void;
  onDownloadDraft: () => void;
}) {
  return (
    <Card className="border-status-warn/40 bg-status-warn/10" data-testid="suite-conflict-banner">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-start gap-2 text-sm text-status-warn">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          <p>
            A newer version of this suite was saved while you were editing. Your draft is still
            here. Save it as a new suite or reload the latest version.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={reloading} onClick={onReload}>
            {reloading ? 'Reloading…' : 'Reload latest version'}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSaveCopy}>
            Save changes as new suite…
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onDownloadDraft}>
            Download draft JSON
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function EditorErrorList({
  messages,
  onSelect,
}: {
  messages: string[];
  onSelect: (message: string) => void;
}) {
  if (messages.length === 0) {
    return null;
  }
  return (
    <Card className="border-destructive/30" data-testid="suite-editor-errors">
      <CardContent className="flex flex-col gap-1.5">
        <p className="font-medium text-destructive text-sm">Fix these issues before saving:</p>
        <ul className="flex flex-col gap-0.5">
          {messages.map((message, index) => (
            <li key={`${message}-${index}`}>
              <button
                type="button"
                className="text-left text-destructive text-xs underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                onClick={() => onSelect(message)}
              >
                {message}
              </button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function RestoredDraftBanner({
  onDiscard,
  onDismiss,
}: {
  onDiscard: () => void;
  onDismiss: () => void;
}) {
  return (
    <Card className="border-live/30 bg-live/5" data-testid="suite-restored-draft-banner">
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          Restored your unsaved draft from this browser session. Save it to keep it as a new
          version, or discard it to return to the saved version.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onDiscard}>
            Discard draft
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
            Dismiss
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function EditorServerError({ message }: { message: string | null }) {
  if (!message) {
    return null;
  }
  return (
    <Card className="border-destructive/30">
      <CardContent>
        <p className="text-destructive text-sm" role="alert">
          {message}
        </p>
      </CardContent>
    </Card>
  );
}
