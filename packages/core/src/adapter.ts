export const SUBMIT_ERROR_MESSAGE = 'Your answers could not be submitted. Please try again.';

export {
  agreeInputId,
  gridInputId,
  optionInputId,
  otherInputId,
  otherOptionId,
  rankingMoveId,
  sliderNoneId,
  surveyPrefix,
  textInputId,
} from './adapter/ids.js';

export {
  baseErrorKeys,
  errorGroups,
  errorMessage,
  gridRowInvalid,
  questionErrors,
  questionMessage,
} from './adapter/errors.js';
export type { ErrorGroup, ErrorGroupsInput } from './adapter/errors.js';

export { DEFAULT_EXIT_TIMEOUT_MS, beginTransition, createMotionController, exitBackAction } from './adapter/exit.js';
export type {
  BeginTransitionOptions,
  ExitBackAction,
  ExitContext,
  ExitDirection,
  ExitOutcome,
  ExitTimer,
  MotionController,
  RevealMode,
  TransitionHandle,
} from './adapter/exit.js';

export { moveRankingItem } from './adapter/ranking.js';
export type { RankingMoveDirection, RankingMoveResult } from './adapter/ranking.js';

export { mergeGridRowAnswer } from './adapter/grid.js';

export {
  AGREE_LABELS,
  RENDERABLE_TYPES,
  RENDERABLE_TYPE_NAMES,
  buildQuestionMaps,
  markAttr,
  progressText,
  resolveLocalizedText,
} from './adapter/view.js';
export type { HeadingTag, QuestionMaps, RenderableQuestion, RenderableType } from './adapter/view.js';

export { answerAt, arrayContains, prefilledKeyMatches, questionPrefilled } from './adapter/prefill.js';
export type { PrefillInput } from './adapter/prefill.js';

export { authoredOptionIndex, gridRowAnswer, orderedOptions, rankingOrder } from './adapter/options.js';

export { SV_ATTR, SV_CLASS } from './adapter/contract.js';

export { focusIntent } from './adapter/focus.js';
export type { FocusIntent } from './adapter/focus.js';

export { readHiddenFields, sanitizeHidden } from './adapter/query.js';

export { openDraft } from './adapter/draft.js';
export type { Draft, DraftStorage } from './adapter/draft.js';
