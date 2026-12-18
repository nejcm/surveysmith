import type { State } from '@surveysmith/core';

export type FocusIntent = 'error-summary' | 'page-heading' | null;

export function pageSignature(state: State): string {
  return `${state.status}\u0000${state.page.sections.join(',')}\u0000${state.page.questions.join(',')}`;
}

export function focusIntent(previous: State | null, next: State): FocusIntent {
  if (Object.keys(next.errors).length > 0) return 'error-summary';
  if (previous === null) return null;
  if (pageSignature(previous) !== pageSignature(next)) return 'page-heading';
  if (previous.progress.currentPage !== next.progress.currentPage) return 'page-heading';
  return null;
}
