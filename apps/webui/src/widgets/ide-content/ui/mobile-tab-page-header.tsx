import { XIcon } from 'lucide-react';
import { type IdeTab, useIdeTabNavigation } from '@/features/ide';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { TabIcon, useTabLabel } from '@/widgets/ide-tabs';

export function MobileTabPageHeader({ tab }: { tab: IdeTab }) {
  const label = useTabLabel(tab);
  const { closeTab } = useIdeTabNavigation();
  const subtitle =
    tab.kind === 'file' && tab.target?.source === 'project' ? tab.target.path : undefined;
  return (
    <div className="shrink-0 border-border/40 border-b md:hidden" data-testid="mobile-tab-header">
      <PageHeader
        icon={
          <PageHeaderIcon>
            <TabIcon tab={tab} />
          </PageHeaderIcon>
        }
        title={label}
        subtitle={subtitle}
        menu={[
          {
            id: 'close-tab',
            label: 'Close tab',
            icon: <XIcon className="size-3.5" />,
            testId: 'mobile-tab-close',
            section: 'primary',
            onClick: () => closeTab(tab.id),
          },
        ]}
      />
    </div>
  );
}
