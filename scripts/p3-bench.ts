import { main } from './p3-bench/run.ts';

try {
  process.exitCode = await main();
} catch (error) {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`p3-bench failed: ${detail}\n`);
  process.exitCode = 2;
}
