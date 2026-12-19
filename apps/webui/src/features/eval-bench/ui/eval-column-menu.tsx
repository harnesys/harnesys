import type { EvalParticipantView, EvalVariantView } from '@harnesys/contracts';
import {
  CopyIcon,
  ExternalLinkIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RocketIcon,
  Settings2Icon,
  Trash2Icon,
} from 'lucide-react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function EvalColumnMenu({
  orgId,
  participant,
  variant,
  canDuplicate,
  canRemove,
  onSettings,
  onDuplicate,
  onDuplicateAndCustomize,
  onRemove,
  onPromote,
  threadId,
}: {
  orgId: string;
  participant: EvalParticipantView;
  variant: EvalVariantView | null;
  canDuplicate: boolean;
  canRemove: boolean;
  onSettings: (participantId: string) => void;
  onDuplicate: (participantId: string) => void;
  onDuplicateAndCustomize: (participantId: string) => void;
  onRemove: (participantId: string) => void;
  onPromote: (variant: EvalVariantView) => void;
  threadId: string | null;
}) {
  const removeLabel =
    participant.runs.length > 0 ? 'Remove participant (has runs)' : 'Remove participant';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-6 text-muted-foreground hover:text-foreground"
            title="Participant actions"
            aria-label={`Actions for ${participant.label}`}
          />
        }
      >
        <MoreHorizontalIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onClick={() => onSettings(participant.id)}>
          <Settings2Icon className="size-3.5" />
          Participant settings
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!canDuplicate} onClick={() => onDuplicate(participant.id)}>
          <CopyIcon className="size-3.5" />
          Duplicate participant
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!canDuplicate}
          onClick={() => onDuplicateAndCustomize(participant.id)}
        >
          <PencilIcon className="size-3.5" />
          Duplicate &amp; customize
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={!canRemove}
          onClick={() => {
            if (canRemove) {
              onRemove(participant.id);
            }
          }}
        >
          <Trash2Icon className="size-3.5" />
          {removeLabel}
        </DropdownMenuItem>
        {threadId ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link to={studioPath.thread(orgId, orgId, threadId)} />}>
              <ExternalLinkIcon className="size-3.5" />
              Open thread
            </DropdownMenuItem>
          </>
        ) : null}
        {variant ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onPromote(variant)}>
              <RocketIcon className="size-3.5" />
              Promote to agent
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
