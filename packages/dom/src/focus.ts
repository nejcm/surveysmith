import type { State } from '@surveysmith/core';

export type FocusIntent = 'error-summary' | 'page-heading' | null;

export function pageSignature(state: State): string {
  return `${state.status}\u0000${state.progress.currentPage}\u0000${state.page.sections.join(',')}`;
}

export function focusIntent(previous: State | null, next: State): FocusIntent {
  if (Object.keys(next.errors).length > 0) return 'error-summary';
  if (previous === null) return null;
  if (previous.status !== next.status) return 'page-heading';
  if (previous.progress.currentPage !== next.progress.currentPage) return 'page-heading';
  return null;
}
