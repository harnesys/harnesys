import { IssueDateField } from './issue-date-field';

export function IssueDueDate({
  value,
  onChange,
  readOnly = false,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  readOnly?: boolean;
}) {
  return (
    <IssueDateField
      value={value}
      onChange={onChange}
      emptyLabel="No due date"
      testIdPrefix="issue-drawer-due"
      readOnly={readOnly}
    />
  );
}
