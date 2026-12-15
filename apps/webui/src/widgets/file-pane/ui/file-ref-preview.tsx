import {
  blobContentBackend,
  type FileRef,
  fileRefPath,
  type OpenFileKind,
} from '@/features/open-file';
import { useAuthedBlobUrl } from '@/shared/api/blob-url';
import { PreviewHint } from '@/widgets/ide-content/ui/preview-hint';
import { useFileDisplayPath } from '../model/use-file-display-path';
import { DxfPreview } from './dxf-preview';
import { FilePreview, type FilePreviewKind } from './file-preview';

export function FileRefPreview({ target, kind }: { target: FileRef; kind: OpenFileKind }) {
  const displayPath = useFileDisplayPath(target);
  if (kind === 'dxf') {
    return <DxfPreview target={target} />;
  }
  return <BlobFilePreview target={target} kind={kind} displayPath={displayPath} />;
}

function BlobFilePreview({
  target,
  kind,
  displayPath,
}: {
  target: FileRef;
  kind: FilePreviewKind;
  displayPath: string;
}) {
  const backend = blobContentBackend(target);
  const { url, error } = useAuthedBlobUrl(backend.load, backend.key);
  if (error) {
    return <PreviewHint text="Could not load file." />;
  }
  if (!url) {
    return <PreviewHint text="Loading..." />;
  }
  const path = fileRefPath(target);
  const project = target.source === 'project' ? target : null;
  return (
    <FilePreview
      url={url}
      name={path}
      kind={kind}
      path={project?.path}
      displayPath={displayPath}
      projectId={project?.projectId}
      worktreeId={project?.worktreeId}
    />
  );
}
