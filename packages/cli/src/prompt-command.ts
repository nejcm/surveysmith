import type { SurveyDefinition } from '@surveysmith/core';
import { buildRespondentPrompt } from '@surveysmith/core/agent';
import { resolve } from 'node:path';
import { errorMessage, formatDiagnostic, sanitizeText, usageError } from './format';
import { helpText } from './help';
import { readSourceFile } from './source-file';
import type { Diagnostic, RunResult } from './types';
import { validateSourceSafe } from './validate-file';

type PromptArgs = {
  file: string;
  url: string;
  help: boolean;
};

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parsePromptArgs(args: string[]): PromptArgs | string {
  let file: string | undefined;
  let url: string | undefined;
  let help = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--url') {
      const value = args[index + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return 'option --url requires a page URL';
      if (url !== undefined) return 'option --url specified more than once';
      url = value;
      index += 1;
    } else if (arg.startsWith('--url=')) {
      const value = arg.slice('--url='.length);
      if (value === '' || value.startsWith('-')) return 'option --url requires a page URL';
      if (url !== undefined) return 'option --url specified more than once';
      url = value;
    } else if (arg.startsWith('-') && arg !== '-') {
      return `unknown option "${arg}"`;
    } else if (file === undefined) {
      file = arg;
    } else {
      return `unexpected argument "${arg}"`;
    }
  }
  if (help) return { file: file ?? '', url: url ?? '', help: true };
  if (file === undefined) return 'missing <file>';
  if (url === undefined) return 'missing --url <page-url>';
  if (!isValidHttpUrl(url)) return 'option --url requires an absolute http or https URL';
  return { file, url, help: false };
}

function validationFailure(displayPath: string, diagnostics: Diagnostic[]): RunResult {
  const lines = diagnostics.map((diagnostic) => formatDiagnostic(displayPath, diagnostic));
  return { code: 1, stdout: '', stderr: lines.length > 0 ? `${lines.join('\n')}\n` : '' };
}

export async function runPrompt(args: string[], cwd: string): Promise<RunResult> {
  const parsed = parsePromptArgs(args);
  if (typeof parsed === 'string') return usageError(parsed);
  if (parsed.help) return { code: 0, stdout: helpText(), stderr: '' };

  const fullPath = resolve(cwd, parsed.file);
  const read = readSourceFile(parsed.file, fullPath);
  if (!read.ok) {
    if (read.kind === 'usage') return usageError(read.message);
    return validationFailure(parsed.file, [read.diagnostic]);
  }
  const outcome = validateSourceSafe(read.source);
  if (outcome.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    return validationFailure(parsed.file, outcome.diagnostics);
  }
  try {
    const definition = outcome.definition as SurveyDefinition;
    const prompt = buildRespondentPrompt(definition, { url: parsed.url });
    return { code: 0, stdout: prompt, stderr: '' };
  } catch (error) {
    return { code: 1, stdout: '', stderr: `surveysmith: ${sanitizeText(errorMessage(error))}\n` };
  }
}
