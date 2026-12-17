import type {
  EvalPromotion,
  EvalPromotionInput,
  EvalVariant,
  EvalVariantFilter,
  InsertEvalVariantInput,
} from './eval-variant.ts';

export abstract class EvalVariantRepositoryPort {
  abstract list(orgId: string, filter?: EvalVariantFilter): Promise<EvalVariant[]>;
  abstract get(orgId: string, variantId: string): Promise<EvalVariant | null>;
  abstract insert(orgId: string, input: InsertEvalVariantInput): Promise<EvalVariant>;
  abstract delete(orgId: string, variantId: string): Promise<void>;
  abstract countParticipantReferences(orgId: string, variantId: string): Promise<number>;
  abstract countBaseVariantReferences(orgId: string, variantId: string): Promise<number>;
  abstract insertPromotion(orgId: string, input: EvalPromotionInput): Promise<void>;
  abstract listPromotions(orgId: string, variantId?: string): Promise<EvalPromotion[]>;
}
