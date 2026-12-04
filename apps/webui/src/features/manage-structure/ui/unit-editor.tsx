import type { DepartmentKind, DepartmentPublic, UpdateDepartmentBody } from '@harnesys/contracts';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import {
  DEPARTMENT_KIND_OPTIONS,
  type Department,
  departmentKindLabel,
} from '@/entities/department';
import { createDepartment, deleteDepartment, updateDepartment } from '@/features/manage-department';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DetailSheetFooter } from '@/shared/ui/detail-sheet';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { parentOptions, unitLabel } from '../model/structure';
import { departmentActionError } from '../model/structure-errors';

interface UnitDraft {
  name: string;
  description: string;
  kind: DepartmentKind;
  parentId: string | null;
}

async function persistUnit(
  queryClient: QueryClient,
  orgId: string,
  unit: Department | null,
  draft: UnitDraft,
): Promise<DepartmentPublic | null> {
  if (!unit) {
    return createDepartment(queryClient, orgId, {
      name: draft.name,
      kind: draft.kind,
      description: draft.description,
      parentId: draft.parentId,
    });
  }
  const body: UpdateDepartmentBody = {};
  if (draft.name !== unit.name) {
    body.name = draft.name;
  }
  if (draft.description !== unit.description) {
    body.description = draft.description;
  }
  if (draft.kind !== unit.kind) {
    body.kind = draft.kind;
  }
  if (draft.parentId !== unit.parentId) {
    body.parentId = draft.parentId;
  }
  if (Object.keys(body).length === 0) {
    return null;
  }
  return updateDepartment(queryClient, orgId, unit.id, body);
}

function isDirty(unit: Department | null, draft: UnitDraft): boolean {
  return (
    unit !== null &&
    (draft.name.trim() !== unit.name ||
      draft.description.trim() !== unit.description ||
      draft.kind !== unit.kind ||
      draft.parentId !== unit.parentId)
  );
}

function saveLabel(pending: boolean, unit: Department | null): string {
  if (pending) {
    return 'Saving...';
  }
  return unit ? 'Save changes' : 'Create unit';
}

export interface UnitForm {
  unit: Department | null;
  name: string;
  description: string;
  kind: DepartmentKind;
  parentId: string | null;
  error: string | null;
  dirty: boolean;
  saving: boolean;
  deleting: boolean;
  childCount: number;
  setName: (value: string) => void;
  setDescription: (value: string) => void;
  setKind: (value: DepartmentKind) => void;
  setParentId: (value: string | null) => void;
  reset: () => void;
  save: () => void;
  confirmRemove: () => void;
}

export function useUnitForm({
  orgId,
  departments,
  unit,
  onCreated,
  onDeleted,
}: {
  orgId: string;
  departments: readonly Department[];
  unit: Department | null;
  onCreated: (departmentId: string) => void;
  onDeleted: () => void;
}): UnitForm {
  const queryClient = useQueryClient();
  const [name, setName] = useState(unit?.name ?? '');
  const [description, setDescription] = useState(unit?.description ?? '');
  const [kind, setKind] = useState<DepartmentKind>(unit?.kind ?? 'department');
  const [parentId, setParentId] = useState<string | null>(unit?.parentId ?? null);
  const [error, setError] = useState<string | null>(null);
  const dirty = isDirty(unit, { name, description, kind, parentId });
  const childCount = unit ? departments.filter((item) => item.parentId === unit.id).length : 0;

  const reset = () => {
    if (!unit) {
      return;
    }
    setName(unit.name);
    setDescription(unit.description);
    setKind(unit.kind);
    setParentId(unit.parentId);
    setError(null);
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      persistUnit(queryClient, orgId, unit, {
        name: name.trim(),
        description: description.trim(),
        kind,
        parentId,
      }),
    onSuccess: (record) => {
      setError(null);
      if (record && !unit) {
        toast.add({ title: 'Unit created', description: record.name });
        onCreated(record.id);
        return;
      }
      if (record) {
        toast.add({ title: 'Unit saved', description: record.name });
      }
    },
    onError: (err: unknown) => {
      setError(departmentActionError(err, departments, 'Could not save unit'));
    },
  });

  const removeMutation = useMutation({
    mutationFn: () => {
      if (!unit) {
        return Promise.resolve();
      }
      return deleteDepartment(queryClient, orgId, unit.id);
    },
    onSuccess: () => {
      if (!unit) {
        return;
      }
      toast.add({ title: 'Unit deleted', description: unit.name });
      onDeleted();
    },
    onError: (err: unknown) => {
      setError(departmentActionError(err, departments, 'Could not delete unit'));
    },
  });

  const confirmRemove = () => {
    if (!unit) {
      return;
    }
    void alert
      .confirm({
        title: `Delete ${unit.name}?`,
        description:
          'Memberships and unit-scoped escalation policies are removed. Members and their agents stay.',
        confirmText: 'Delete unit',
        variant: 'destructive',
      })
      .then((confirmed) => {
        if (confirmed) {
          removeMutation.mutate();
        }
      });
  };

  return {
    unit,
    name,
    description,
    kind,
    parentId,
    error,
    dirty,
    saving: saveMutation.isPending,
    deleting: removeMutation.isPending,
    childCount,
    setName,
    setDescription,
    setKind,
    setParentId,
    reset,
    save: () => saveMutation.mutate(),
    confirmRemove,
  };
}

export function UnitFields({
  form,
  departments,
  canManage,
}: {
  form: UnitForm;
  departments: readonly Department[];
  canManage: boolean;
}) {
  const { unit, name, description, kind, parentId, error } = form;
  const parentChoices = parentOptions(departments, unit?.id ?? null);
  const parentItems = {
    '': 'No parent (root)',
    ...Object.fromEntries(
      parentChoices.map((department) => [department.id, unitLabel(departments, department.id)]),
    ),
  };
  const kindItems = Object.fromEntries(
    DEPARTMENT_KIND_OPTIONS.map((option) => [option, departmentKindLabel(option)]),
  );
  return (
    <div className="flex flex-col gap-4" data-testid="structure-unit-editor">
      {!canManage ? (
        <p className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-2 text-muted-foreground text-xs leading-4">
          Read-only. Managing units requires the member.manage capability.
        </p>
      ) : null}
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="structure-unit-name">Name</FieldLabel>
          <Input
            id="structure-unit-name"
            value={name}
            disabled={!canManage}
            placeholder="Platform"
            data-testid="structure-unit-name"
            onChange={(event) => form.setName(event.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>Kind</FieldLabel>
            <Select
              value={kind}
              items={kindItems}
              disabled={!canManage}
              onValueChange={(next) => form.setKind(next ?? 'department')}
            >
              <SelectTrigger className="w-full" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEPARTMENT_KIND_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {departmentKindLabel(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Parent unit</FieldLabel>
            <Select
              value={parentId ?? ''}
              items={parentItems}
              disabled={!canManage}
              onValueChange={(next) => form.setParentId(next === '' || next === null ? null : next)}
            >
              <SelectTrigger className="w-full" size="sm">
                <SelectValue placeholder="No parent (root)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">No parent (root)</SelectItem>
                {parentChoices.map((department) => (
                  <SelectItem key={department.id} value={department.id}>
                    {unitLabel(departments, department.id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="structure-unit-description">Description</FieldLabel>
          <Textarea
            id="structure-unit-description"
            value={description}
            disabled={!canManage}
            placeholder="What this unit owns and how accountability works."
            className="min-h-20"
            data-testid="structure-unit-description"
            onChange={(event) => form.setDescription(event.target.value)}
          />
        </Field>
      </FieldGroup>
      {error ? <SettingsErrorBanner message={error} testId="structure-unit-error" /> : null}
    </div>
  );
}

export function UnitFormFooter({
  form,
  canManage,
  onCancel,
}: {
  form: UnitForm;
  canManage: boolean;
  onCancel?: () => void;
}) {
  if (!canManage) {
    return null;
  }
  const { unit } = form;
  const blocked = form.childCount > 0;
  return (
    <DetailSheetFooter>
      {unit ? (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={form.deleting || blocked}
          title={
            blocked
              ? `Move or delete its ${form.childCount} child unit${form.childCount === 1 ? '' : 's'} first`
              : undefined
          }
          data-testid="structure-unit-delete"
          onClick={form.confirmRemove}
        >
          <Trash2Icon />
          Delete unit
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        {unit && form.dirty ? (
          <Button type="button" size="sm" variant="ghost" onClick={form.reset}>
            Discard
          </Button>
        ) : null}
        {!unit && onCancel ? (
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          disabled={form.saving || !form.name.trim() || (unit !== null && !form.dirty)}
          data-testid="structure-unit-save"
          onClick={form.save}
        >
          {saveLabel(form.saving, unit)}
        </Button>
      </div>
    </DetailSheetFooter>
  );
}
