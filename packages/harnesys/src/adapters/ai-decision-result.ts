import type { DecisionAnswer, DecisionBox } from '../domain/decision.ts';

function isNumberRecord(value: unknown): value is Record<string, number> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value as Record<string, unknown>).every(
      (item) => typeof item === 'number' && Number.isFinite(item),
    )
  );
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value as Record<string, unknown>).every((item) => typeof item === 'string')
  );
}

function isBox(value: unknown): value is DecisionBox {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const box = value as Record<string, unknown>;
  return ['top', 'bottom', 'left', 'right'].every(
    (edge) => typeof box[edge] === 'number' && Number.isFinite(box[edge]),
  );
}

export function answerOf(raw: unknown): DecisionAnswer | undefined {
  if (raw === null || typeof raw !== 'object') {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (record.type === 'boolean' && typeof record.probability === 'number') {
    return { type: 'boolean', probability: record.probability };
  }
  if (record.type === 'choice' && typeof record.choice === 'string') {
    return {
      type: 'choice',
      choice: record.choice,
      ...(isNumberRecord(record.probabilities) ? { probabilities: record.probabilities } : {}),
    };
  }
  if (record.type === 'score' && typeof record.score === 'number') {
    return {
      type: 'score',
      score: record.score,
      ...(isNumberRecord(record.probabilities) ? { probabilities: record.probabilities } : {}),
    };
  }
  if (record.type === 'box' && isBox(record.box)) {
    return { type: 'box', box: record.box };
  }
  return undefined;
}

export interface AnswerMetadata {
  confidence: Record<string, number>;
  legend: Record<string, Record<string, string>>;
  cost?: number;
}

function mergeAnswerEntry(id: string, entry: unknown, out: AnswerMetadata): void {
  if (entry === null || typeof entry !== 'object') {
    return;
  }
  const fields = entry as Record<string, unknown>;
  if (typeof fields.confidence === 'number') {
    out.confidence[id] = fields.confidence;
  }
  if (isStringRecord(fields.legend)) {
    out.legend[id] = fields.legend;
  }
}

function openRouterMetadata(record: Record<string, unknown>, out: AnswerMetadata): void {
  const answers = record.answers;
  if (answers !== null && typeof answers === 'object') {
    for (const [id, entry] of Object.entries(answers as Record<string, unknown>)) {
      mergeAnswerEntry(id, entry, out);
    }
  }
  const usage = record.usage;
  if (usage !== null && typeof usage === 'object') {
    const cost = (usage as Record<string, unknown>).cost;
    if (typeof cost === 'number') {
      out.cost = cost;
    }
  }
}

function typeSafeMetadata(record: Record<string, unknown>, out: AnswerMetadata): void {
  if (isNumberRecord(record.confidence)) {
    Object.assign(out.confidence, record.confidence);
  }
  if (record.legend === null || typeof record.legend !== 'object') {
    return;
  }
  for (const [id, legend] of Object.entries(record.legend as Record<string, unknown>)) {
    if (isStringRecord(legend)) {
      out.legend[id] = legend;
    }
  }
}

export function metadataOf(providerMetadata: unknown): AnswerMetadata {
  const out: AnswerMetadata = { confidence: {}, legend: {} };
  if (providerMetadata === null || typeof providerMetadata !== 'object') {
    return out;
  }
  const meta = providerMetadata as Record<string, unknown>;
  if (meta.openrouter !== null && typeof meta.openrouter === 'object') {
    openRouterMetadata(meta.openrouter as Record<string, unknown>, out);
  }
  if (meta.typesafe !== null && typeof meta.typesafe === 'object') {
    typeSafeMetadata(meta.typesafe as Record<string, unknown>, out);
  }
  return out;
}

export function warningsOf(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((warning) => {
    if (warning === null || typeof warning !== 'object') {
      return String(warning);
    }
    const record = warning as Record<string, unknown>;
    const type = typeof record.type === 'string' ? record.type : 'warning';
    if (typeof record.feature !== 'string') {
      return type;
    }
    return `${type}: ${record.feature}`;
  });
}
