import type { SourceCapabilities } from '@/shared/api/sources';
import type { SettingsNavGroup } from '@/shared/config/settings-nav';
import { SettingsNav } from '@/widgets/settings-nav/settings-nav';
import {
  PROJECT_SETTINGS_GROUPS,
  type ProjectSettingsCategory,
} from '../model/project-settings-nav.ts';

export function isProjectSettingsCategoryAvailable(
  category: ProjectSettingsCategory,
  capabilities: SourceCapabilities | null,
): boolean {
  if (!capabilities) {
    return true;
  }
  if (category === 'git') {
    return capabilities.git;
  }
  if (category === 'knowledge') {
    return capabilities.knowledge;
  }
  return true;
}

function projectSettingsGroups(capabilities: SourceCapabilities | null): SettingsNavGroup[] {
  return PROJECT_SETTINGS_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      isProjectSettingsCategoryAvailable(item.id as ProjectSettingsCategory, capabilities),
    ),
  })).filter((group) => group.items.length > 0);
}

export interface ProjectSettingsNavProps {
  category: ProjectSettingsCategory;
  capabilities?: SourceCapabilities | null;
  onSelect: (category: ProjectSettingsCategory) => void;
  className?: string;
}
export function ProjectSettingsNav({
  category,
  capabilities = null,
  onSelect,
  className,
}: ProjectSettingsNavProps) {
  return (
    <div className={className} data-testid="project-settings-nav">
      <div className="w-full shrink-0 md:w-40">
        <SettingsNav
          groups={projectSettingsGroups(capabilities)}
          active={category}
          onSelect={(id) => onSelect(id as ProjectSettingsCategory)}
          testIdPrefix="project-settings-nav"
        />
      </div>
    </div>
  );
}
