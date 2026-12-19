import type { EvalFailureTaxonomy } from '@harnesys/contracts';

export interface TaxonomyEvidence {
  code: EvalFailureTaxonomy;
  evidence: string[];
}

export function addTaxonomy(
  list: TaxonomyEvidence[],
  code: EvalFailureTaxonomy,
  evidence: string,
): void {
  const existing = list.find((entry) => entry.code === code);
  if (existing === undefined) {
    list.push({ code, evidence: [evidence.slice(0, 400)] });
    return;
  }
  if (existing.evidence.length < 20 && !existing.evidence.includes(evidence.slice(0, 400))) {
    existing.evidence.push(evidence.slice(0, 400));
  }
}
