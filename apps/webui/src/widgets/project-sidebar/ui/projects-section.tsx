import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BrainCircuitIcon,
  EyeIcon,
  EyeOffIcon,
  LoaderCircleIcon,
  PlusIcon,
  SearchIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { useProjects } from '@/entities/project';
import { openAddSourceDialog } from '@/features/attach-source';
import { openFindInFilesDialog } from '@/features/find-in-files';
import { patchKnowledgeIndexState } from '@/features/manage-knowledge-index/model/patch-knowledge-index-state';
import { openSemanticSearchDialog } from '@/features/semantic-search';
import { watchKnowledgeIndexStates } from '@/shared/api/events';
import { selfNodeCached } from '@/shared/api/fleet';
import {
  knowledgeIndexStateQueryKey,
  knowledgeIndexStatesQuery,
} from '@/shared/api/knowledge-index';
import { useOrgId } from '@/shared/config/location';
import { useExplorerHiddenStore } from '../model/explorer-hidden.store';
import { useHiddenSourceIds, useSourceVisibilityStore } from '../model/source-visibility.store';
import { SidebarMenu, type SidebarMenuSection } from './sidebar-menu';
import { SourceRootIcon } from './source-root-icon';

export function ProjectsTitle() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  const { data: indexStates } = useQuery({
    ...knowledgeIndexStatesQuery(orgId),
    enabled: Boolean(orgId),
  });
  useEffect(() => {
    if (!(orgId && indexStates)) {
      return;
    }
    for (const state of indexStates) {
      queryClient.setQueryData(knowledgeIndexStateQueryKey(orgId, state.sourceId), state);
    }
  }, [orgId, indexStates, queryClient]);
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchKnowledgeIndexStates((sourceId, state) => {
      patchKnowledgeIndexState(queryClient, orgId, sourceId, state);
    }, orgId);
  }, [orgId, queryClient]);
  const isIndexing = indexStates?.some((state) => state.status === 'running') ?? false;
  return (
    <span className="flex items-center gap-1.5">
      Sources
      {isIndexing ? (
        <LoaderCircleIcon
          className="size-3.5 animate-spin text-muted-foreground"
          data-testid="files-indexing"
          aria-label="Indexing"
        />
      ) : null}
    </span>
  );
}
export function ProjectsActions() {
  const orgId = useOrgId() ?? '';
  const showHidden = useExplorerHiddenStore((state) => state.showHidden);
  const setShowHidden = useExplorerHiddenStore((state) => state.setShowHidden);
  const { data: projects } = useProjects();
  const sources = projects ?? [];
  const hidden = useHiddenSourceIds(orgId);
  const toggleHidden = useSourceVisibilityStore((state) => state.toggleHidden);
  const showAll = useSourceVisibilityStore((state) => state.showAll);
  const startAddSource = () => {
    void openAddSourceDialog({ tab: 'folder' });
  };
  const sections: SidebarMenuSection[] = [];
  if (sources.length > 0) {
    sections.push({
      id: 'sources',
      label: 'Sources',
      items: [
        ...sources.map((source) => ({
          kind: 'switch' as const,
          id: source.id,
          label: <span className="min-w-0 flex-1 truncate">{source.name}</span>,
          testId: `projects-source-visibility-${source.id}`,
          checked: !hidden.includes(source.id),
          onCheckedChange: (checked: boolean) => toggleHidden(orgId, source.id, !checked),
          leading: (
            <SourceRootIcon
              driver={source.driver}
              hasGit={source.hasGit === true}
              hasRemote={source.gitRemote != null}
              isDefault={source.isDefault === true}
              isLocal={source.hostId != null && source.hostId === selfNodeCached()}
              open={false}
            />
          ),
        })),
        ...(hidden.length > 0
          ? [
              {
                kind: 'action' as const,
                id: 'show-all-sources',
                label: 'Show all sources',
                testId: 'projects-show-all-sources',
                onClick: () => showAll(orgId),
              },
            ]
          : []),
      ],
    });
  }
  sections.push({
    id: 'files',
    label: 'Files',
    items: [
      {
        kind: 'switch',
        id: 'show-hidden',
        label: showHidden ? 'Hide hidden files' : 'Show hidden files',
        checked: showHidden,
        onCheckedChange: setShowHidden,
        leading: showHidden ? <EyeOffIcon className="size-3" /> : <EyeIcon className="size-3" />,
      },
    ],
  });
  sections.push({
    id: 'actions',
    label: 'Actions',
    items: [
      {
        kind: 'action',
        id: 'semantic-search',
        label: 'Semantic search',
        icon: BrainCircuitIcon,
        testId: 'projects-semantic-search',
        onClick: () => {
          void openSemanticSearchDialog();
        },
      },
      {
        kind: 'action',
        id: 'find-in-files',
        label: 'Find in files',
        icon: SearchIcon,
        testId: 'projects-find-in-files',
        onClick: () => {
          void openFindInFilesDialog();
        },
      },
      {
        kind: 'action',
        id: 'add-source',
        label: 'Add source',
        icon: PlusIcon,
        testId: 'projects-add-project',
        onClick: startAddSource,
      },
    ],
  });
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Sources actions', testId: 'projects-section-menu' },
        search: 'projects',
        createAction: {
          label: 'Add source',
          testId: 'projects-header-create',
          onClick: startAddSource,
        },
        sections,
      }}
    />
  );
}

export { ProjectsTrees } from './projects-trees';
