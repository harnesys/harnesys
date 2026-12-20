import type {
  IssueFireTrailEntry,
  IssuePublic,
  IssueScriptRunPublic,
  IssueWorkflowRunPublic,
} from '@harnesys/contracts';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { ISSUE_TYPES, type IssueType } from '@harnesys/studio-shared';
import type { Agent } from '@/entities/agent';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import type { IssueBoardRecord } from '@/shared/api/issues';
import { entityColorTintClass } from '@/shared/lib/entity-colors';
import { formatFullDate } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Label } from '@/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { sortedStatuses, statusOf } from '../../model/board-columns';
import { resolveBoardIcon } from '../../model/board-icons';
import type { IssueFormDraft } from '../../model/issue-draft';
import {
  ISSUE_PRIORITY_META,
  ISSUE_PRIORITY_OPTIONS,
  issueTypeIcon,
  priorityMeta,
} from '../../model/issue-meta';
import { IssueAssignmentField } from './issue-assignment-field';
import { IssueBlockedNotice } from './issue-blocked-notice';
import { IssueDateField } from './issue-date-field';
import { IssueDueDate } from './issue-due-date';
import { IssueFireTrail } from './issue-fire-trail';
import { IssueLabelField } from './issue-label-input';
import { IssueRedispatchButton } from './issue-redispatch-button';
import { IssueScriptRuns } from './issue-script-runs';
import { IssueThreadField } from './issue-thread-field';
import { IssueWorkflowRuns } from './issue-workflow-runs';

export type MetadataBoardOption = Pick<
  IssueBoardRecord,
  'id' | 'name' | 'icon' | 'color' | 'rules'
>;

export interface MetadataPanelProps {
  orgId: string;
  draft: IssueFormDraft;
  issue: IssueRecord;
  publicIssue: IssuePublic | null;
  scriptRuns?: IssueScriptRunPublic[];
  workflowRuns?: IssueWorkflowRunPublic[];
  agents: Agent[];
  boards: MetadataBoardOption[];
  statuses: BoardStatus[];
  readOnly: boolean;
  onDraftChange: (draft: IssueFormDraft) => void;
  onStatusChange: (statusKey: string) => void;
  assigneePickerOpen: boolean;
  onAssigneePickerOpenChange: (open: boolean) => void;
  onBoardChange: (boardId: string) => void;
  onDetailReload: () => void;
  onClose: () => void;
}

function MetaField({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="font-medium text-muted-foreground text-xs">{title}</Label>
      {children}
    </div>
  );
}

function instantOf(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const stamp = Date.parse(value);
  return Number.isNaN(stamp) ? null : stamp;
}

function isAfterInstant(value: string | null, other: string | null): boolean {
  const left = instantOf(value);
  const right = instantOf(other);
  return left !== null && right !== null && left > right;
}

export function IssueMetadataPanel({
  orgId,
  draft,
  issue,
  publicIssue,
  scriptRuns = [],
  workflowRuns = [],
  agents,
  boards,
  statuses,
  readOnly,
  onDraftChange,
  onStatusChange,
  assigneePickerOpen,
  onAssigneePickerOpenChange,
  onBoardChange,
  onDetailReload,
  onClose,
}: MetadataPanelProps) {
  const timeZone = useOrgTimeZone();
  const fireTrail: IssueFireTrailEntry[] = publicIssue?.fireTrail ?? issue.fireTrail;
  return (
    <div className="w-full min-w-0 shrink-0 space-y-5 border-t p-4 text-xs md:min-h-0 md:w-64 md:overflow-y-auto md:border-t-0 md:p-6">
      <MetaField title="Status">
        <Select
          items={sortedStatuses(statuses).map((item) => ({
            value: item.key,
            label: item.label,
          }))}
          value={draft.statusKey}
          onValueChange={(value) => value && onStatusChange(String(value))}
        >
          <SelectTrigger className="w-full">
            <SelectValue>
              {(value: unknown) => {
                const current = statusOf(statuses, String(value));
                return (
                  <SelectChip
                    icon={
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: current?.color ?? '#94a3b8' }}
                      />
                    }
                    label={current?.label ?? String(value)}
                  />
                );
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {sortedStatuses(statuses).map((status) => (
              <SelectItem key={status.key} value={status.key}>
                <span className="flex items-center gap-2">
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: status.color ?? '#94a3b8' }}
                  />
                  {status.label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </MetaField>

      <MetaField title="Assignee">
        <IssueAssignmentField
          orgId={orgId}
          issue={issue}
          readOnly={readOnly}
          pickerOpen={assigneePickerOpen}
          onPickerOpenChange={onAssigneePickerOpenChange}
          onChanged={onDetailReload}
        />
      </MetaField>

      {issue.dispatch?.kind === 'agent' ? (
        <>
          <IssueThreadField
            issue={issue}
            agentId={issue.dispatch.agentId}
            agents={agents}
            readOnly={readOnly}
            onOpened={onClose}
          />

          <IssueRedispatchButton
            orgId={orgId}
            issueId={issue.id}
            statuses={statuses}
            statusKey={issue.statusKey}
            readOnly={readOnly}
            onDispatched={onDetailReload}
          />
        </>
      ) : null}

      <MetaField title="Board">
        <Select
          items={boards.map((board) => ({ value: board.id, label: board.name }))}
          value={issue.boardId}
          onValueChange={(value) => value && onBoardChange(String(value))}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Select board">
              {(value: unknown) => {
                const board = boards.find((item) => item.id === value);
                if (!board) {
                  return 'Select board';
                }
                const BoardIcon = resolveBoardIcon(board.icon);
                return (
                  <SelectChip
                    icon={
                      <span
                        className={cn(
                          'inline-flex size-4 shrink-0 items-center justify-center rounded',
                          entityColorTintClass(board.color),
                        )}
                      >
                        <BoardIcon className="size-3" />
                      </span>
                    }
                    label={board.name}
                  />
                );
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {boards.map((board) => (
              <SelectItem key={board.id} value={board.id}>
                {board.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </MetaField>

      <MetaField title="Type">
        <Select
          items={ISSUE_TYPES.map((item) => ({ value: item, label: item }))}
          value={draft.type}
          onValueChange={(value) => onDraftChange({ ...draft, type: value as IssueType })}
        >
          <SelectTrigger className="w-full">
            <SelectValue>
              {(value: unknown) => (
                <SelectChip icon={issueTypeIcon(value as IssueType)} label={String(value)} />
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {ISSUE_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                <span className="flex items-center gap-2">
                  {issueTypeIcon(type)}
                  {type}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </MetaField>

      <MetaField title="Priority">
        <Select
          items={ISSUE_PRIORITY_OPTIONS.map((item) => ({
            value: String(item),
            label: ISSUE_PRIORITY_META[item].label,
          }))}
          value={String(draft.priority)}
          onValueChange={(value) => onDraftChange({ ...draft, priority: Number(value) })}
        >
          <SelectTrigger className="w-full">
            <SelectValue>
              {(value: unknown) => {
                const meta = priorityMeta(Number(value));
                return <SelectChip icon={meta.icon} label={meta.label} />;
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {ISSUE_PRIORITY_OPTIONS.map((value) => {
              const meta = priorityMeta(value);
              return (
                <SelectItem key={value} value={String(value)}>
                  <span className="flex items-center gap-2">
                    {meta.icon}
                    {meta.label}
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </MetaField>

      <MetaField title="Start date">
        <IssueDateField
          value={draft.startDate}
          onChange={(startDate) => {
            const clampDue = isAfterInstant(startDate, draft.dueDate);
            onDraftChange({ ...draft, startDate, ...(clampDue ? { dueDate: startDate } : {}) });
          }}
          emptyLabel="No start date"
          testIdPrefix="issue-drawer-start"
          readOnly={readOnly}
        />
      </MetaField>

      <MetaField title="Due Date">
        <IssueDueDate
          value={draft.dueDate}
          onChange={(dueDate) => {
            const clampStart = isAfterInstant(draft.startDate, dueDate);
            onDraftChange({ ...draft, dueDate, ...(clampStart ? { startDate: dueDate } : {}) });
          }}
          readOnly={readOnly}
        />
      </MetaField>

      <IssueLabelField
        orgId={orgId}
        selected={draft.labels}
        onChange={(labels) => onDraftChange({ ...draft, labels })}
      />

      <div className="space-y-2.5 border-t pt-4 text-[11px] text-muted-foreground">
        {issue.createdBy ? (
          <ReadOnlyRow label="Created by" value={issue.createdBy.displayName} />
        ) : null}
        <ReadOnlyRow label="Created" value={formatFullDate(issue.createdAt, timeZone)} />
        <ReadOnlyRow label="Updated" value={formatFullDate(issue.updatedAt, timeZone)} />
        {issue.closedAt ? (
          <ReadOnlyRow label="Closed" value={formatFullDate(issue.closedAt, timeZone)} />
        ) : null}
      </div>

      {publicIssue?.blockedReason ? (
        <IssueBlockedNotice
          issueId={issue.id}
          blockedReason={publicIssue.blockedReason}
          retryAt={publicIssue.retryAt}
        />
      ) : null}

      {scriptRuns.length > 0 ? (
        <MetaField title="Script steps">
          <IssueScriptRuns
            runs={scriptRuns}
            rules={boards.find((board) => board.id === issue.boardId)?.rules ?? []}
          />
        </MetaField>
      ) : null}

      <MetaField title="Workflow runs">
        <IssueWorkflowRuns
          orgId={orgId}
          issue={publicIssue}
          runs={workflowRuns}
          readOnly={readOnly}
          onChanged={onDetailReload}
        />
      </MetaField>

      {fireTrail.length > 0 ? (
        <MetaField title="Fires">
          <IssueFireTrail
            orgId={orgId}
            issueId={issue.id}
            fireTrail={fireTrail}
            agents={agents}
            statuses={statuses}
            rules={boards.find((board) => board.id === issue.boardId)?.rules ?? []}
          />
        </MetaField>
      ) : null}
    </div>
  );
}

function ReadOnlyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span>{label}</span>
      <span className="font-semibold text-foreground">{value}</span>
    </div>
  );
}

function SelectChip({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}
