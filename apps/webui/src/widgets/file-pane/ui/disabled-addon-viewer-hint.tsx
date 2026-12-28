import { FileTextIcon } from 'lucide-react';
import { type FileRef, fileExtension, fileRefPath } from '@/features/open-file';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';

export interface OptionalAddonViewerHint {
  addonId: string;
  addonTitle: string;
  formatLabel: string;
}

const DOCUMENTS_EXTENSIONS = new Set(['docx', 'xlsx', 'xls']);
const DOCUMENTS_MEDIA_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

export function optionalAddonViewerHint(target: FileRef): OptionalAddonViewerHint | null {
  const path = fileRefPath(target);
  const ext = fileExtension(path);
  const mediaType =
    target.source === 'thread-attachment' ||
    target.source === 'issue-attachment' ||
    target.source === 'feed-attachment'
      ? target.mediaType.toLowerCase()
      : '';
  if (DOCX_MATCH(ext, mediaType)) {
    return {
      addonId: 'harnesys.documents',
      addonTitle: 'Documents',
      formatLabel: 'Word (.docx)',
    };
  }
  if (XLSX_MATCH(ext, mediaType)) {
    return {
      addonId: 'harnesys.documents',
      addonTitle: 'Documents',
      formatLabel: ext === 'xls' ? 'Excel (.xls)' : 'Excel (.xlsx)',
    };
  }
  if (DOCUMENTS_EXTENSIONS.has(ext) || DOCUMENTS_MEDIA_TYPES.has(mediaType)) {
    return {
      addonId: 'harnesys.documents',
      addonTitle: 'Documents',
      formatLabel: 'Office document',
    };
  }
  return null;
}

function DOCX_MATCH(ext: string, mediaType: string): boolean {
  return (
    ext === 'docx' ||
    mediaType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

function XLSX_MATCH(ext: string, mediaType: string): boolean {
  return (
    ext === 'xlsx' ||
    ext === 'xls' ||
    mediaType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mediaType === 'application/vnd.ms-excel'
  );
}

export function DisabledAddonViewerHint({
  hint,
  path,
}: {
  hint: OptionalAddonViewerHint;
  path: string;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
        data-testid="disabled-addon-viewer-hint"
        data-addon-id={hint.addonId}
      >
        <div className="flex size-10 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground">
          <FileTextIcon className="size-5" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1">
          <p className="font-medium text-foreground text-sm">
            Enable the {hint.addonTitle} add-on to preview {hint.formatLabel} files
          </p>
          <p className="text-muted-foreground text-xs">
            This file requires the optional <span className="font-medium">{hint.addonTitle}</span>{' '}
            add-on (<code className="rounded bg-muted px-1 py-0.5 text-[11px]">{hint.addonId}</code>
            ). Enable it in your organization&apos;s Add-ons settings to preview and work with Word
            (.docx) and Excel (.xlsx, .xls) files.
          </p>
        </div>
      </div>
      <FileViewerStatusBar path={path}>
        <span className="px-1">{hint.addonTitle} add-on disabled</span>
      </FileViewerStatusBar>
    </div>
  );
}
