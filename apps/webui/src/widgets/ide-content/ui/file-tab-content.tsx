import {
  type FileRef,
  fileRefKey,
  fileRefKind,
  fileRefPath,
  isTextFileRef,
} from '@/features/open-file';
import { useOrgId } from '@/shared/config/location';
import { Spinner } from '@/shared/ui/spinner';
import {
  AddonViewerFrame,
  DisabledAddonViewerHint,
  FileRefPreview,
  optionalAddonViewerHint,
  TextEditor,
  useAddonViewerState,
} from '@/widgets/file-pane';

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
  const refPath = fileRefPath(target);
  const project = target.source === 'project' ? target : null;
  const { viewer, isPending } = useAddonViewerState(orgId, refPath);
  if (orgId && viewer && (project !== null || viewer.mode === 'view')) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-file">
        <AddonViewerFrame
          key={fileRefKey(target)}
          orgId={orgId}
          projectId={project?.projectId}
          path={refPath}
          viewer={viewer}
          target={target}
        />
      </div>
    );
  }
  const addonHint = optionalAddonViewerHint(target);
  if (addonHint !== null) {
    if (orgId && isPending) {
      return (
        <div
          className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground"
          data-testid="ide-file"
        >
          <Spinner className="size-5" />
        </div>
      );
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-file">
        <DisabledAddonViewerHint hint={addonHint} path={refPath} />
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
