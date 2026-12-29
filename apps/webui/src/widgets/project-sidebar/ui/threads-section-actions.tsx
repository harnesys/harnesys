import { PlusIcon } from 'lucide-react';
import { useAllSection } from '../model/all-section.store';
import { ALL_FLAT_SORT_OPTIONS } from '../model/all-threads-view';
import { useStartChat } from './all-section';
import { AllSectionsOptions, AllUnitOptions, AllViewOptions } from './all-sections-menu';
import { SidebarMenu, type SidebarMenuSection } from './sidebar-menu';
import { useThreadsMarkAllReadItem } from './threads-actions-menu';

export function ThreadsSectionActions() {
  const startChat = useStartChat();
  const flatSort = useAllSection((state) => state.flatSort);
  const setFlatSort = useAllSection((state) => state.setFlatSort);
  const markAllRead = useThreadsMarkAllReadItem();
  const sections: SidebarMenuSection[] = [
    {
      id: 'sort',
      label: 'Sort by',
      items: [
        {
          kind: 'radio',
          id: 'flat-sort',
          value: flatSort,
          onValueChange: (value) => {
            if (value === 'time' || value === 'agent') {
              setFlatSort(value);
            }
          },
          options: ALL_FLAT_SORT_OPTIONS.map((option) => ({
            value: option.id,
            label: option.label,
            testId: `all-flat-sort-${option.id}`,
          })),
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        {
          kind: 'submenu',
          id: 'configure-unit',
          label: 'Unit',
          testId: 'all-configure-unit',
          contentClassName: 'w-64 p-2',
          children: <AllUnitOptions />,
        },
        {
          kind: 'submenu',
          id: 'configure-options',
          label: 'View',
          testId: 'all-configure-view',
          contentClassName: 'w-64 p-2',
          children: <AllViewOptions />,
        },
        {
          kind: 'submenu',
          id: 'configure-sections',
          label: 'Sections',
          testId: 'all-configure-sections',
          contentClassName: 'w-64 p-2',
          children: <AllSectionsOptions />,
        },
      ],
    },
    {
      id: 'actions',
      label: 'Actions',
      items: [
        {
          kind: 'action',
          id: 'new-chat',
          label: 'New chat',
          icon: PlusIcon,
          testId: 'all-create-chat',
          onClick: startChat,
        },
        markAllRead,
      ],
    },
  ];
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Threads actions', testId: 'threads-section-menu' },
        search: 'threads',
        createAction: {
          label: 'New chat',
          testId: 'threads-header-create',
          onClick: startChat,
        },
        sections,
      }}
    />
  );
}
