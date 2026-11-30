import type { SourceCapabilities } from '@/shared/api/sources';
import type { ProjectSettingsCategory } from '../model/project-settings-nav.ts';
import { GeneralPane } from './general-pane';
import { GitPane } from './git-pane';
import { MemoryPane } from './memory-pane';
import { isProjectSettingsCategoryAvailable } from './project-settings-nav.tsx';

export function ProjectSettingsCategoryPanes({
  category,
  capabilities,
  projectId,
  onClose,
}: {
  category: ProjectSettingsCategory;
  capabilities: SourceCapabilities | null;
  projectId: string;
  onClose: () => void;
}) {
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
      <div
        className="flex min-w-0 flex-col gap-4 pr-3 pl-0.5"
        data-testid={`project-settings-pane-${category}`}
      >
        <CategoryPane
          category={category}
          capabilities={capabilities}
          projectId={projectId}
          onClose={onClose}
        />
      </div>
    </div>
  );
}

function CategoryPane({
  category,
  capabilities,
  projectId,
  onClose,
}: {
  category: ProjectSettingsCategory;
  capabilities: SourceCapabilities | null;
  projectId: string;
  onClose: () => void;
}) {
  if (!isProjectSettingsCategoryAvailable(category, capabilities)) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="project-settings-unavailable">
        This source does not support {category === 'git' ? 'Git' : 'knowledge indexing'}.
      </p>
    );
  }
  switch (category) {
    case 'general':
      return <GeneralPane projectId={projectId} onClose={onClose} />;
    case 'git':
      return <GitPane projectId={projectId} />;
    case 'knowledge':
      return <MemoryPane projectId={projectId} />;
  }
}
