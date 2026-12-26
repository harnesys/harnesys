export interface PickerOption {
  id: string;
  title: string;
  description: string;
}
export interface PickerRowEdit {
  label: string;
  testId: string;
  onClick(): void;
}
export interface PickerStrings {
  placeholder: string;
  loading: string;
  empty: string;
  noMatch(query: string): string;
}
export function filterPickerOptions<T extends PickerOption>(
  query: string,
  options: readonly T[],
): T[] {
  const normalized = query.toLowerCase();
  return options.filter(
    (option) =>
      option.title.toLowerCase().includes(normalized) ||
      option.description.toLowerCase().includes(normalized),
  );
}
export function pickerEmptyLine({
  optionCount,
  loading,
  query,
  strings,
}: {
  optionCount: number;
  loading: boolean;
  query: string;
  strings: PickerStrings;
}): string {
  if (optionCount > 0) {
    return strings.noMatch(query);
  }
  if (loading) {
    return strings.loading;
  }
  return strings.empty;
}
