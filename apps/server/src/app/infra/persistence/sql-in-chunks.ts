export const SQL_IN_BATCH_SIZE = 500;

export function chunkSqlValues<T>(values: readonly T[], batchSize = SQL_IN_BATCH_SIZE): T[][] {
  if (values.length === 0) {
    return [];
  }
  const batches: T[][] = [];
  for (let start = 0; start < values.length; start += batchSize) {
    batches.push(values.slice(start, start + batchSize));
  }
  return batches;
}
