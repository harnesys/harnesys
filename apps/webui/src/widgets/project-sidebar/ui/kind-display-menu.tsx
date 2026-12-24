import { useAllSection } from '../model/all-section.store';
import {
  ALL_KIND_LABELS,
  DISPLAY_OPTIONS_BY_KIND,
  type FoldableThreadKind,
} from '../model/all-threads-view';
import { SidebarMenu } from './sidebar-menu';

export function KindDisplayMenu({
  kind,
  scope = 'active',
  testId = scope === 'archived' ? `archived-display-mode-${kind}` : `all-display-mode-${kind}`,
}: {
  kind: FoldableThreadKind;
  scope?: 'active' | 'archived';
  testId?: string;
}) {
  const mode = useAllSection((state) =>
    scope === 'archived' ? state.archivedDisplayModes[kind] : state.displayModes[kind],
  );
  const setDisplayMode = useAllSection((state) =>
    scope === 'archived' ? state.setArchivedDisplayMode : state.setDisplayMode,
  );
  const options = DISPLAY_OPTIONS_BY_KIND[kind];
  const current = options.find((option) => option.id === mode);
  const label = `${ALL_KIND_LABELS[kind]} display: ${current?.label ?? mode}`;
  return (
    <SidebarMenu
      config={{
        trigger: { label, testId, icon: 'display' },
        sections: [
          {
            id: 'display',
            label: 'Display',
            items: [
              {
                kind: 'radio',
                id: 'mode',
                value: mode,
                onValueChange: (value) => {
                  const option = options.find((item) => item.id === value);
                  if (option) {
                    setDisplayMode(kind, option.id);
                  }
                },
                options: options.map((option) => ({
                  value: option.id,
                  label: option.label,
                  testId: `${testId}-${option.id}`,
                })),
              },
            ],
          },
        ],
      }}
    />
  );
}
