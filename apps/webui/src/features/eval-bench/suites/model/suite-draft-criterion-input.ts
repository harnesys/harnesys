export interface CriterionBase {
  id: string;
  weight?: number;
  required: boolean;
  afterTurn?: number;
}

export function parseOptionalNumber(
  raw: string,
  label: string,
  options: { min: number; exclusiveMin?: boolean; max?: number },
  errors: string[],
): number | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const value = Number(trimmed);
  const minOk = options.exclusiveMin ? value > options.min : value >= options.min;
  const maxOk = options.max === undefined || value <= options.max;
  if (!Number.isFinite(value) || !minOk || !maxOk) {
    const lower = options.exclusiveMin ? `greater than ${options.min}` : `at least ${options.min}`;
    const range = options.max === undefined ? lower : `${lower} and at most ${options.max}`;
    errors.push(`${label} must be ${range}`);
    return undefined;
  }
  return value;
}

export function parseOptionalInt(
  raw: string,
  label: string,
  options: { min: number; max?: number },
  errors: string[],
): number | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!/^\d+$/.test(trimmed)) {
    errors.push(`${label} must be a whole number`);
    return undefined;
  }
  const value = Number(trimmed);
  const maxOk = options.max === undefined || value <= options.max;
  if (value < options.min || !maxOk) {
    const range =
      options.max === undefined
        ? `at least ${options.min}`
        : `between ${options.min} and ${options.max}`;
    errors.push(`${label} must be ${range}`);
    return undefined;
  }
  return value;
}
