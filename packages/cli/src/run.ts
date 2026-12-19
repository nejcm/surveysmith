import { readFileSync } from 'node:fs';
import { runExport } from './commands/export.js';
import { runLint } from './commands/lint.js';
import { runPrompt } from './commands/prompt.js';
import { runValidate } from './commands/validate.js';
import { usageError } from './format.js';
import { helpText } from './help.js';
import type { RunOptions, RunResult } from './types.js';

export type { RunOptions, RunResult } from './types.js';

function packageVersion(): string {
  try {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version?: string;
    };
    return manifest.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export async function runCli(args: string[], options: RunOptions = {}): Promise<RunResult> {
  const cwd = options.cwd ?? process.cwd();
  if (args.length === 0) return usageError('missing command; run "surveysmith --help" for usage');
  const [command, ...rest] = args;
  if (command === '--help' || command === '-h') {
    return { code: 0, stdout: helpText(), stderr: '' };
  }
  if (command === '--version' || command === '-V') {
    return { code: 0, stdout: `surveysmith ${packageVersion()}\n`, stderr: '' };
  }
  if (command === 'validate') return runValidate(rest, cwd);
  if (command === 'lint') return runLint(rest, cwd);
  if (command === 'export') return runExport(rest, cwd);
  if (command === 'prompt') return runPrompt(rest, cwd);
  if (command === undefined) return usageError('missing command');
  return usageError(`unknown command "${command}"; run "surveysmith --help" for usage`);
}
