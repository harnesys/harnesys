import { main } from './p2-bench/run.ts';

try {
  process.exitCode = await main();
} catch (error) {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`p2-bench failed: ${detail}\n`);
  process.exitCode = 2;
}
