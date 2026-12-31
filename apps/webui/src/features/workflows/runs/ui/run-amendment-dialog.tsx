import {
  type CreateWorkflowAmendmentBody,
  type WorkflowAmendment,
  WorkflowNodeSchema,
  type WorkflowRun,
  type WorkflowSpec,
  type WorkflowStep,
  type WorkflowValidationIssue,
} from '@harnesys/contracts';
import { LockIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatJsonText, parseJsonText } from '@/features/workflows/common';
import { validateWorkflow } from '@/shared/api/workflows';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { listSpecNodes, nodeIdentityError, replaceSpecNode } from '../model/run-amendment-spec';
import {
  computeAmendmentLocks,
  computeAmendmentPatch,
  effectiveAmendmentForRun,
  validateAmendmentDraft,
} from '../model/run-amendments';
import { classifyRunActionError } from '../model/run-controls';
import {
  AmendmentHistoryItem,
  AmendmentValidationIssues,
  initialAmendmentSelection,
} from './run-amendment-dialog-bits';
import { RunAmendmentNodeList } from './run-amendment-node-list';
import type { UseRunActionsResult } from './use-run-actions';

export interface RunAmendmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  run: WorkflowRun;
  baseSpec: WorkflowSpec;
  steps: readonly WorkflowStep[];
  amendments: readonly WorkflowAmendment[];
  actions: UseRunActionsResult;
}

export function RunAmendmentDialog({
  open,
  onOpenChange,
  orgId,
  run,
  baseSpec,
  steps,
  amendments,
  actions,
}: RunAmendmentDialogProps) {
  const wasOpen = useRef(false);
  const locks = computeAmendmentLocks(baseSpec, steps);
  const currentAmendment = effectiveAmendmentForRun(run, amendments);
  const amendmentBase = currentAmendment?.derivedSpec ?? baseSpec;
  const [draftSpec, setDraftSpec] = useState<WorkflowSpec>(amendmentBase);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editorText, setEditorText] = useState('');
  const [editorError, setEditorError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [serverIssues, setServerIssues] = useState<WorkflowValidationIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      const entries = listSpecNodes(amendmentBase);
      const selected = initialAmendmentSelection(entries, locks);
      setDraftSpec(amendmentBase);
      setSelectedKey(selected);
      const entry = entries.find((candidate) => candidate.key === selected);
      setEditorText(entry === undefined ? '' : formatJsonText(entry.node));
      setEditorError(null);
      setReason('');
      setChangeNote('');
      setServerIssues([]);
      setSaving(false);
      setPublishing(false);
    }
    wasOpen.current = open;
  }, [open, amendmentBase, locks]);

  const entries = listSpecNodes(draftSpec);
  const selectedEntry = entries.find((entry) => entry.key === selectedKey) ?? null;
  const selectedLocked =
    selectedEntry !== null && locks.lockedNodeIds.includes(selectedEntry.node.id);
  const localValidation = validateAmendmentDraft(amendmentBase, draftSpec, locks);
  const patch = computeAmendmentPatch(amendmentBase, draftSpec);
  const dirty = patch.length > 0;
  const localErrors = localValidation.issues.filter((issue) => issue.severity === 'error');
  const canSaveAsVersion = (dirty || currentAmendment !== null) && localValidation.valid;

  const selectNode = (key: string): void => {
    const entry = entries.find((candidate) => candidate.key === key);
    if (entry === undefined) {
      return;
    }
    setSelectedKey(key);
    setEditorText(formatJsonText(entry.node));
    setEditorError(null);
    setServerIssues([]);
  };

  const changeEditorText = (text: string): void => {
    setEditorText(text);
    setServerIssues([]);
    if (selectedEntry === null || selectedLocked) {
      return;
    }
    const parsed = parseJsonText(text);
    if (!parsed.ok) {
      setEditorError(parsed.error);
      return;
    }
    const nodeResult = WorkflowNodeSchema.safeParse(parsed.value);
    if (!nodeResult.success) {
      setEditorError(nodeResult.error.issues[0]?.message ?? 'Invalid node JSON');
      return;
    }
    const identity = nodeIdentityError(selectedEntry.node, nodeResult.data);
    if (identity !== null) {
      setEditorError(identity);
      return;
    }
    const nextSpec = replaceSpecNode(draftSpec, selectedEntry.key, nodeResult.data);
    if (nextSpec === null) {
      setEditorError('Could not update this node');
      return;
    }
    setEditorError(null);
    setDraftSpec(nextSpec);
  };

  const saveAmendment = async (): Promise<void> => {
    if (!dirty || !localValidation.valid) {
      return;
    }
    setSaving(true);
    setServerIssues([]);
    try {
      const validation = await validateWorkflow(orgId, { spec: draftSpec });
      if (!validation.valid) {
        const errors = validation.issues.filter((issue) => issue.severity === 'error');
        if (errors.length > 0) {
          setServerIssues(validation.issues);
          return;
        }
      }
      const body: CreateWorkflowAmendmentBody = {
        baseVersionId: run.versionId,
        derivedSpec: draftSpec,
        patch,
        ...(currentAmendment === null ? {} : { previousAmendmentId: currentAmendment.id }),
        ...(reason.trim().length === 0 ? {} : { reason: reason.trim() }),
      };
      const created = await actions.createAmendment(body);
      if (created !== null) {
        onOpenChange(false);
      }
    } catch (error) {
      const info = classifyRunActionError(error, 'Could not validate amendment');
      toast.add({ type: 'error', title: info.title, description: info.description });
    } finally {
      setSaving(false);
    }
  };

  const saveAsVersion = async (): Promise<void> => {
    if (!canSaveAsVersion) {
      return;
    }
    setPublishing(true);
    setServerIssues([]);
    try {
      let amendmentId = currentAmendment?.id;
      if (dirty) {
        const body: CreateWorkflowAmendmentBody = {
          baseVersionId: run.versionId,
          derivedSpec: draftSpec,
          patch,
          ...(currentAmendment === null ? {} : { previousAmendmentId: currentAmendment.id }),
          ...(reason.trim().length === 0 ? {} : { reason: reason.trim() }),
        };
        const created = await actions.createAmendment(body);
        if (created === null) {
          return;
        }
        amendmentId = created.id;
      }
      if (amendmentId === undefined) {
        return;
      }
      const saved = await actions.saveAsVersion(amendmentId, changeNote);
      if (saved !== null) {
        setChangeNote('');
      }
    } finally {
      setPublishing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl" data-testid="run-amendment-dialog">
        <DialogHeader>
          <DialogTitle>Amend unstarted steps</DialogTitle>
          <DialogDescription>
            Started, waited on and completed steps are locked. Edits are saved as an immutable
            amendment for the remaining parts of this run; future runs use a new version.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-3">
              <RunAmendmentNodeList
                entries={entries}
                selectedKey={selectedKey}
                lockedNodeIds={locks.lockedNodeIds}
                lockedReasons={locks.lockedReasons}
                onSelect={selectNode}
              />
              <div className="flex min-w-0 flex-col gap-1.5" data-testid="run-amendment-history">
                <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  Amendments ({amendments.length})
                </span>
                {amendments.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">No amendments yet.</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {[...amendments]
                      .sort(
                        (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
                      )
                      .map((amendment) => (
                        <AmendmentHistoryItem
                          key={amendment.id}
                          amendment={amendment}
                          current={amendment.id === currentAmendment?.id}
                        />
                      ))}
                  </ul>
                )}
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              {selectedEntry === null ? (
                <p className="text-muted-foreground text-xs">Select a node to edit.</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm">{selectedEntry.label}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {selectedEntry.nodeType}:{selectedEntry.node.id}
                    </span>
                    {selectedLocked ? (
                      <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        <LockIcon aria-hidden="true" className="size-3" />
                        {locks.lockedReasons[selectedEntry.node.id] ?? 'Locked'}
                      </span>
                    ) : null}
                  </div>
                  <Textarea
                    rows={14}
                    className="font-mono text-xs"
                    value={editorText}
                    aria-label="Node JSON"
                    aria-invalid={editorError === null ? undefined : true}
                    disabled={selectedLocked || saving}
                    data-testid="run-amendment-node-editor"
                    onChange={(event) => changeEditorText(event.target.value)}
                  />
                  {editorError === null ? null : (
                    <ErrorNotice
                      title="Invalid node"
                      message={editorError}
                      testId="run-amendment-node-error"
                    />
                  )}
                </>
              )}
              <AmendmentValidationIssues localIssues={localErrors} serverIssues={serverIssues} />
              {!dirty && entries.length > 0 ? (
                <p className="text-muted-foreground text-xs" data-testid="run-amendment-unchanged">
                  No changes yet.
                </p>
              ) : null}
              <Field>
                <FieldLabel htmlFor="run-amendment-reason">Reason (optional)</FieldLabel>
                <Input
                  id="run-amendment-reason"
                  value={reason}
                  placeholder="Why is this part being changed?"
                  disabled={saving}
                  data-testid="run-amendment-reason"
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              <div className="flex min-w-0 flex-col gap-2 rounded-md border p-2.5">
                <span className="font-medium text-xs">Save as new version</span>
                <p className="text-[11px] text-muted-foreground">
                  Saves the current amendment as a new draft workflow version for future runs.
                  Existing amendments stay attached to this run.
                </p>
                <div className="flex min-w-0 items-center gap-2">
                  <Input
                    value={changeNote}
                    placeholder="Change note (optional)"
                    aria-label="Change note"
                    disabled={publishing}
                    data-testid="run-save-version-note"
                    onChange={(event) => setChangeNote(event.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canSaveAsVersion || publishing || saving}
                    data-testid="run-save-version"
                    onClick={() => void saveAsVersion()}
                  >
                    {publishing ? <Spinner className="size-3.5" /> : null}
                    Save as version
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            data-testid="run-amendment-cancel"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!dirty || !localValidation.valid || saving || publishing}
            data-testid="run-amendment-save"
            onClick={() => void saveAmendment()}
          >
            {saving ? <Spinner className="size-3.5" /> : null}
            Save amendment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
