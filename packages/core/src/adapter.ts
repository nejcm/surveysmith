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
