import type {
  ActorPublic,
  BoardFlowWarning,
  BoardRule,
  ExecutionProfileListItem,
} from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import { AlertTriangleIcon, LocateFixedIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { Button } from '@/shared/ui/button';
import type { BoardFlowSelection } from '../model/board-flow';
import { warningTitle } from '../model/board-flow-warning-copy';
import type { useBoardRuleEditor } from '../model/use-board-rule-editor';
import type { useBoardStatusEditor } from '../model/use-board-status-editor';

export interface RuleEditorContext {
  orgId: string;
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: Department[];
  labels: IssueLabelRecord[];
  profiles: ExecutionProfileListItem[];
  defaultProfileId: string;
  ordered: BoardRule[];
  editor: ReturnType<typeof useBoardRuleEditor>;
  statusEditor: ReturnType<typeof useBoardStatusEditor>;
  onSelect: (selection: BoardFlowSelection | null) => void;
  onWarning: (warning: BoardFlowWarning) => void;
  onWarningFix: (warning: BoardFlowWarning) => void;
  onRuleFocus: (rule: BoardRule) => void;
}

export function WarningRow({
  warning,
  onClick,
  action,
}: {
  warning: BoardFlowWarning;
  onClick?: () => void;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-1.5 pl-2.5 transition-colors focus-within:ring-2 focus-within:ring-amber-500/40 hover:border-amber-500/70 hover:bg-amber-500/10">
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer gap-1.5 text-left outline-none"
        title="Show this place on the canvas"
        data-testid={`board-flow-warning-${warning.kind}`}
        onClick={onClick}
      >
        <AlertTriangleIcon
          aria-hidden="true"
          className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium text-[10px] text-amber-700 dark:text-amber-400">
            {warningTitle(warning)}
          </span>
          <span className="break-words text-[10px] text-muted-foreground leading-snug">
            {warning.message}
          </span>
        </div>
        <LocateFixedIcon
          aria-hidden="true"
          className="mt-0.5 size-3 shrink-0 text-muted-foreground/70"
        />
      </button>
      {action === undefined ? null : (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-6 shrink-0 px-2 text-[10px]"
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
      {children}
    </h3>
  );
}
