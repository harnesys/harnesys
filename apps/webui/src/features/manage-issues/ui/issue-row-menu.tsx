import type { IssueRecord } from '@harnesys/studio-shared';
import { ArchiveIcon, ArchiveRestoreIcon, CheckIcon, MoreHorizontalIcon } from 'lucide-react';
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:text-foreground"
          />
        }
        onClick={(event) => event.stopPropagation()}
      >
        <MoreHorizontalIcon className="size-4" />
        <span className="sr-only">Issue actions</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="text-xs">Priority</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {ISSUE_PRIORITY_OPTIONS.map((value) => {
              const meta = priorityMeta(value);
              return (
                <DropdownMenuItem
                  key={value}
                  className="flex items-center gap-2 text-xs"
                  onClick={() => {
                    void setIssuePriority(orgId, issue.id, value);
                  }}
                >
                  {meta.icon}
                  <span className="flex-1">{meta.label}</span>
                  {issue.priority === value ? <CheckIcon className="size-3 text-primary" /> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="flex items-center gap-2 text-xs"
          onClick={() => {
            void archiveIssue(orgId, issue.id, !archived);
          }}
        >
          {archived ? (
            <ArchiveRestoreIcon className="size-3.5" />
          ) : (
            <ArchiveIcon className="size-3.5" />
          )}
          {archived ? 'Restore' : 'Archive'}
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          className="text-xs"
          onClick={() => {
            void confirmDeleteIssue(issue).then((confirmed) => {
              if (confirmed) {
                void deleteIssue(orgId, issue.id);
              }
            });
          }}
        >
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
