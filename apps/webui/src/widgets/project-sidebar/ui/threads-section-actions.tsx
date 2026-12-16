import { PlusIcon } from 'lucide-react';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/shared/ui/dropdown-menu';
import { AllFlatSortOptions } from './all-flat-sort-menu';
import { useStartChat } from './all-section';
import { ThreadsSearchMenuItem } from './all-section-toolbar';
import { AllConfigureOptions } from './all-sections-menu';
import { SectionMenu } from './section-menu';
import { ThreadsMarkAllReadItem } from './threads-actions-menu';

export function ThreadsSectionActions() {
  const startChat = useStartChat();
  return (
    <SectionMenu label="Threads actions" contentClassName="w-56" testId="threads-section-menu">
      <ThreadsSearchMenuItem />
      <DropdownMenuItem
        data-testid="all-create-chat"
        onClick={() => {
          startChat();
        }}
      >
        <PlusIcon className="size-3" />
        New chat
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-testid="all-flat-sort">Sort by</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <AllFlatSortOptions />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-testid="all-configure">Configure view</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-64 p-2">
          <AllConfigureOptions />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSeparator />
      <ThreadsMarkAllReadItem />
    </SectionMenu>
  );
}
