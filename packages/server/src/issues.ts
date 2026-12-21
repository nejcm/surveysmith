import type { Issue } from '@nejcm/surveysmith-core';

export function issue(code: string, path: string, hint?: string): Issue {
  const message = code.slice(code.indexOf('/') + 1);
  return hint === undefined
    ? { code, severity: 'error', path, message }
    : { code, severity: 'error', path, message, hint };
}
