# Changelog

## Unreleased

### Core

- Expand `@surveysmith/core/adapter` with the shared exit-transition state machine (`DEFAULT_EXIT_TIMEOUT_MS`, `createMotionController`, `exitBackAction`, `beginTransition` and their types), pure interaction decisions (`moveRankingItem`, `mergeGridRowAnswer`), and `SUBMIT_ERROR_MESSAGE`. Switch `@surveysmith/dom` and `@surveysmith/react` to import them (re-exporting `DEFAULT_EXIT_TIMEOUT_MS`, `ExitContext`, `ExitDirection` and `ExitOutcome` from both adapters for source compatibility).
- Add the documented, semver-covered `@surveysmith/core/adapter` public subpath for adapter authors, seeded with the nine deterministic control id builders (`surveyPrefix`, `optionInputId`, `otherOptionId`, `otherInputId`, `sliderNoneId`, `textInputId`, `agreeInputId`, `gridInputId`, `rankingMoveId`), and switch `@surveysmith/dom` and `@surveysmith/react` to import them from `@surveysmith/core/adapter`.
- Add `next(options?: NextOptions)` (`{ blocked?: Record<string, Issue[]> }`) to `Survey` so `@surveysmith/dom` and `@surveysmith/react` (which require this lockstep core API) validate the current page through core when inputs report `validity.badInput`, without running whole-submission validation. Blocked issues take precedence for visible answerable questions on the current page, off-page and hidden blocked ids are ignored, and no `step-changed`/`answer-committed` events or adapter `onExit` hooks run when blocked. **Behavior note:** blocked-input errors from `@surveysmith/dom` and `@surveysmith/react` now land in `state.errors` and notify `subscribe` listeners (previously they were adapter-local), while live error clearing while editing stays adapter-local until the next `setAnswer` or navigation.
- Fix hidden-field allow-list enforcement in `createSurvey`: drop undeclared, empty or disallowed `hidden` values when `field.values` is defined, and resolve `validateSubmission` paths and validators with sanitized hidden values while continuing to reject disallowed values with `submission/unknown-hidden-value`.

### React

- Order `multi`-mode `grid` row selections in `getState().answers` by `question.columns` order as `@surveysmith/dom` already does; submitted payloads are unchanged.
- Initial `@surveysmith/react` adapter: `useSurvey`, `<Survey>`, renderers for all 15 question types, SSR/hydration, StrictMode safety, prefill/hidden-field handling, exit-hook support and the optional `onSurvey` callback exposing the core survey instance.
