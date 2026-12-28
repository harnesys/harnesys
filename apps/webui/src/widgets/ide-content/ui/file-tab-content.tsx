import { type FileRef, fileRefKey, fileRefKind, isTextFileRef } from '@/features/open-file';
import { useOrgId } from '@/shared/config/location';
import { AddonViewerFrame, FileRefPreview, TextEditor, useAddonViewer } from '@/widgets/file-pane';

export function FileTabContent({
  target,
  dirty,
  active,
}: {
  target: FileRef;
  dirty: boolean;
  active: boolean;
}) {
  const orgId = useOrgId();
  const project = target.source === 'project' ? target : null;
  const viewer = useAddonViewer(orgId, project?.path ?? '');
  if (orgId && project && viewer) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-file">
        <AddonViewerFrame
          key={project.path}
          orgId={orgId}
          projectId={project.projectId}
          path={project.path}
          viewer={viewer}
        />
      </div>
    );
  }
  const kind = fileRefKind(target);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-file">
      {isTextFileRef(target) ? (
        <TextEditor key={fileRefKey(target)} target={target} dirty={dirty} active={active} />
      ) : (
        <FileRefPreview target={target} kind={kind} />
      )}
    </div>
  );
}
