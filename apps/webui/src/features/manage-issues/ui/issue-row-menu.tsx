import type { IssueRecord } from '@harnesys/studio-shared';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckIcon,
  EllipsisIcon,
  FlagIcon,
  Trash2Icon,
} from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { confirmDeleteIssue } from '../model/issue-dialogs';
import { ISSUE_PRIORITY_OPTIONS, priorityMeta } from '../model/issue-meta';
import { archiveIssue, deleteIssue, setIssuePriority } from '../model/issues';

export function IssueRowMenu({ issue, orgId }: { issue: IssueRecord; orgId: string }) {
  const archived = issue.archivedAt !== null;
  const currentPriority = priorityMeta(issue.priority);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground/70 hover:text-foreground"
            aria-label="Issue actions"
            title="Issue actions"
          />
        }
        onClick={(event) => event.stopPropagation()}
      >
        <EllipsisIcon className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <FlagIcon className="text-muted-foreground" />
            <span className="flex-1">Priority</span>
            <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
              <span className={cn('size-1.5 rounded-full', currentPriority.dot)} />
              {currentPriority.label}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-40">
            {ISSUE_PRIORITY_OPTIONS.map((value) => {
              const meta = priorityMeta(value);
              const active = issue.priority === value;
              return (
                <DropdownMenuItem
                  key={value}
                  className="gap-2"
                  onClick={() => {
                    void setIssuePriority(orgId, issue.id, value);
                  }}
                >
                  {meta.icon}
                  <span className="flex-1">{meta.label}</span>
                  {active ? <CheckIcon className="size-3.5 text-primary" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            void archiveIssue(orgId, issue.id, !archived);
          }}
        >
          {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          {archived ? 'Restore issue' : 'Archive issue'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            void confirmDeleteIssue(issue).then((confirmed) => {
              if (confirmed) {
                void deleteIssue(orgId, issue.id);
              }
            });
          }}
        >
          <Trash2Icon />
          Delete issue
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
