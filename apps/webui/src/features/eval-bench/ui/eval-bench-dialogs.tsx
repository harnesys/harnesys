import type {
  EvalBenchSnapshot,
  EvalParticipantTarget,
  EvalVariantView,
} from '@harnesys/contracts';
import { EvalPromoteDialog } from '../lab/ui/eval-promote-dialog';
import { EvalAddColumnDialog } from './eval-add-column-dialog';
import { EvalDeleteDialog } from './eval-delete-dialog';
import { EvalPromptDialog } from './eval-prompt-dialog';
import { EvalResetDialog } from './eval-reset-dialog';

export function EvalBenchDialogs({
  orgId,
  snapshot,
  running,
  addOpen,
  promptOpen,
  renameOpen,
  resetOpen,
  deleteOpen,
  promoteVariant,
  onCloseAdd,
  onAdd,
  onClosePrompt,
  onCloseRename,
  onUpdateBench,
  onCloseReset,
  onReset,
  onCloseDelete,
  onDelete,
  onClosePromote,
}: {
  orgId: string;
  snapshot: EvalBenchSnapshot;
  running: boolean;
  addOpen: boolean;
  promptOpen: boolean;
  renameOpen: boolean;
  resetOpen: boolean;
  deleteOpen: boolean;
  promoteVariant: EvalVariantView | null;
  onCloseAdd: () => void;
  onAdd: (target: EvalParticipantTarget) => Promise<void>;
  onClosePrompt: () => void;
  onCloseRename: () => void;
  onUpdateBench: (input: { title?: string; prompt?: string }) => Promise<void>;
  onCloseReset: () => void;
  onReset: () => Promise<void>;
  onCloseDelete: () => void;
  onDelete: () => Promise<void>;
  onClosePromote: () => void;
}) {
  return (
    <>
      {resetOpen ? (
        <EvalResetDialog
          benchTitle={snapshot.bench.title}
          onClose={onCloseReset}
          onConfirm={onReset}
        />
      ) : null}
      {promptOpen ? (
        <EvalPromptDialog bench={snapshot.bench} onClose={onClosePrompt} onSave={onUpdateBench} />
      ) : null}
      {renameOpen ? (
        <EvalPromptDialog
          bench={snapshot.bench}
          mode="rename"
          onClose={onCloseRename}
          onSave={onUpdateBench}
        />
      ) : null}
      {deleteOpen ? (
        <EvalDeleteDialog
          benchTitle={snapshot.bench.title}
          onClose={onCloseDelete}
          onConfirm={onDelete}
        />
      ) : null}
      {addOpen && !running ? (
        <EvalAddColumnDialog orgId={orgId} onClose={onCloseAdd} onAdd={onAdd} />
      ) : null}
      {promoteVariant ? (
        <EvalPromoteDialog
          key={promoteVariant.id}
          orgId={orgId}
          variant={promoteVariant}
          onClose={onClosePromote}
        />
      ) : null}
    </>
  );
}
