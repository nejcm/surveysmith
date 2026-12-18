export type IssueSeverity = 'error' | 'warning';

export type Issue = {
  code: string;
  severity: IssueSeverity;
  path: string;
  message: string;
  hint?: string;
};

export type Diagnostic = Issue & {
  line: number;
  column: number;
};

export type RunResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export type RunOptions = {
  cwd?: string;
};

export const MAX_CONDITION_DEPTH = 32;
