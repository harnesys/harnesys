import { z } from 'zod';

export const optionalAmount = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value === '' || Number.isFinite(Number(value)), 'Must be a number')
  .transform((value) => (value === '' ? undefined : Number(value)));
export const optionalPrice = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value === '' || Number.isFinite(Number(value)), 'Must be a number')
  .transform((value) => (value === '' ? undefined : value));
export const optionalPositiveInt = z
  .string()
  .transform((value) => value.trim())
  .refine(
    (value) => value === '' || (Number.isFinite(Number(value)) && Number(value) >= 1),
    'Must be a positive number',
  )
  .transform((value) => (value === '' ? undefined : Math.floor(Number(value))));
export function fieldText(value: number | undefined): string {
  return value == null ? '' : String(value);
}
export function priceText(value: string | undefined): string {
  return value == null || value === '' ? '' : value;
}
