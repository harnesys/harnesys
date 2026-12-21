import { runCli } from './gates/gate-cli.ts';

process.exitCode = await runCli(process.argv.slice(2));
