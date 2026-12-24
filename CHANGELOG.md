# Changelog

## Unreleased

### Packages

- Relicense to the MIT + NO CLAUDE License (MITNC-1.0).

## [0.2.0](https://github.com/nejcm/surveysmith/compare/v0.1.2...v0.2.0) - 2026-12-21

### Core

- `parsePrefill` now accepts prefilled answers for questions hidden only because their conditions depend on questions the link leaves unanswered. The value stays hidden, unsubmitted and out of every condition until the respondent's answers show the question, then appears marked as prefilled and editable; it is dropped from the submission if the question stays hidden. Answers the link itself hides are still rejected with `submission/hidden-answer`. `meta.prefilled` and the prefill notice count include these deferred values.
- The respondent prompt now allows answers to questions whose conditions depend on questions left to the human.

## [0.1.2](https://github.com/nejcm/surveysmith/compare/v0.1.1...v0.1.2) - 2026-12-21

### Packages

- Add homepage and issue tracker links to the published package manifests.

## [0.1.1](https://github.com/nejcm/surveysmith/compare/v0.1.0...v0.1.1) - 2026-12-21

### Example

- Add a light/dark theme button to the sample survey. The page follows the system theme until you choose one, then remembers it in local storage.
- Stop storing `meta.client` with sample survey responses; only `outcome` and `prefilled` (without `email`) are kept in `meta`.
- Serve the sample survey page with a per-request nonce `Content-Security-Policy`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- Add the sample survey `TURNSTILE_ENABLED` setting (`"true"` by default; `"false"` omits the Turnstile guard and widget). An invalid value, or `"true"` without both Turnstile keys, makes every request return `500`.
- Add the sample survey `SUBMISSION_LIMIT` setting (`unlimited` by default, `N` or `N/SECONDS`), enforced by `submissionLimit` with a D1 store in the `submission_limits` table of `migrations/0001_init.sql`. A local database that applied the older `0001` must be deleted or re-created.
- Cap sample survey submit bodies at a size computed from the survey's text limits plus 16 KiB, instead of a fixed 256 KiB.

### Server

- Add the `submissionLimit({ limit, secret, store, ip?, retryAfterSeconds? })` guard for per-respondent limits: `limit` is `'unlimited'`, `'N'` (forever) or `'N/SECONDS'` (per window), or `{ max, windowSeconds? }`, parsed by the new `parseSubmissionLimit`. It keys a `SubmissionLimitStore` by an HMAC of the survey id and the client's IPv4 address or IPv6 `/64` (default from `CF-Connecting-IP`), so each survey has its own limit, answers repeats with `429` `submission/rate-limited` and `Retry-After`, and fails closed with `500` without a client address. `createMemorySubmissionLimitStore({ maxKeys? })` is a process-local store for tests and development.

### DOM and React

- Add opt-in draft persistence to `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react`: `mount(el, def, { onSubmit, draft: () => sessionStorage })` or `<Survey draft={() => sessionStorage} />` restores answers, hidden values, shuffle order and the current page after a reload and removes the entry once `onSubmit` resolves. Built on the new `openDraft` and `DraftStorage` in `@nejcm/surveysmith-core/adapter`; `DraftStorage` is re-exported from both adapters. React reads the entry after hydration, never during render. Off by default.
- Add the optional Aurora theme with automatic light and dark palettes. Import `themes/aurora.css` after the adapter’s `styles.css`.
- Redesign the optional survey stylesheet as a responsive card with zinc surfaces, ink primary buttons, highlighted selections and automatic dark mode. All 25 existing tokens remain. Use the new `--sv-color-line` for subtle borders and `--sv-color-focus` for native selections and error summary links.

### Core

- Dispatch built-in question types through a single internal descriptor table in `packages/core/src/builtin-types.ts` (answer state, validation, submission, conditions, operators, references and adapters), keep custom types on their separate path, give prefill its own coercion table in `agent/prefill.ts`, and document the built-in-type checklist in `docs/spec.md`. Public API and existing behavior are unchanged; `packages/core/test/type-contract.test.ts` pins the contract.
- Fix `multi` answers with an authored `other` option: when Other is off, the selected authored option is kept instead of the whole answer being dropped (matching `single`, `parsePrefill` and `meta.prefilled`).
- Make the `@nejcm/surveysmith-cli` `export` and `lint` type switches compiler-exhaustive so a new built-in type fails typecheck until both handle it, and clarify the `getOptionOrder` docs for an authored `other` option.
- Export `MAX_CONDITION_DEPTH` (`32`) from `@nejcm/surveysmith-core/validate` so core validation messages and `@nejcm/surveysmith-cli` share the single condition nesting limit constant, and derive `@nejcm/surveysmith-cli` localized-field structural validation paths from `schema/v1.json`.
- Move the remaining shared adapter modules (`SV_ATTR`, `SV_CLASS`, `focusIntent`/`FocusIntent`, `readHiddenFields`, `sanitizeHidden`) into `@nejcm/surveysmith-core/adapter`, reuse core's hidden-field allow-list rule in `query.ts` while preserving repeated-parameter and explicit-override URL semantics, remove duplicate adapter copies (leaving only `styles.css` copied), and keep public re-exports on `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react` source-compatible.
- Expand `@nejcm/surveysmith-core/adapter` with shared view, error, prefill and option/ranking helpers (`errorMessage`, `questionErrors`, `questionMessage`, `baseErrorKeys`, `gridRowInvalid`, `errorGroups`, `resolveLocalizedText`, `progressText`, `markAttr`, `AGREE_LABELS`, `RENDERABLE_TYPE_NAMES`, `RENDERABLE_TYPES`, `buildQuestionMaps`, `answerAt`, `arrayContains`, `prefilledKeyMatches`, `questionPrefilled`, `gridRowAnswer`, `authoredOptionIndex`, `orderedOptions`, `rankingOrder` and their types), replace the temporary `resolveText` helper in `moveRankingItem` with `resolveLocalizedText`, and switch `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react` to import them while keeping public adapter re-exports (`errorMessage`, `resolveLocalizedText`, `progressText`, `RENDERABLE_TYPES`) source-compatible. The subpath exports only helpers that `@nejcm/surveysmith-dom` or `@nejcm/surveysmith-react` import; `primaryControlId`, `errorTargetId`, `isOtherEnabled`, `selectsOther` and `isRecord` stay internal (see `docs/spec.md`).
- Expand `@nejcm/surveysmith-core/adapter` with the shared exit-transition state machine (`DEFAULT_EXIT_TIMEOUT_MS`, `createMotionController`, `exitBackAction`, `beginTransition` and their types), pure interaction decisions (`moveRankingItem`, `mergeGridRowAnswer`), and `SUBMIT_ERROR_MESSAGE`. Switch `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react` to import them (re-exporting `DEFAULT_EXIT_TIMEOUT_MS`, `ExitContext`, `ExitDirection` and `ExitOutcome` from both adapters for source compatibility).
- Add the documented, semver-covered `@nejcm/surveysmith-core/adapter` public subpath for adapter authors, seeded with the nine deterministic control id builders (`surveyPrefix`, `optionInputId`, `otherOptionId`, `otherInputId`, `sliderNoneId`, `textInputId`, `agreeInputId`, `gridInputId`, `rankingMoveId`), and switch `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react` to import them from `@nejcm/surveysmith-core/adapter`.
- Add `next(options?: NextOptions)` (`{ blocked?: Record<string, Issue[]> }`) to `Survey` so `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react` (which require this lockstep core API) validate the current page through core when inputs report `validity.badInput`, without running whole-submission validation. Blocked issues take precedence for visible answerable questions on the current page, off-page and hidden blocked ids are ignored, and no `step-changed`/`answer-committed` events or adapter `onExit` hooks run when blocked. **Behavior note:** blocked-input errors from `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react` now land in `state.errors` and notify `subscribe` listeners (previously they were adapter-local), while live error clearing while editing stays adapter-local until the next `setAnswer` or navigation.
- Fix hidden-field allow-list enforcement in `createSurvey`: drop undeclared, empty or disallowed `hidden` values when `field.values` is defined, and resolve `validateSubmission` paths and validators with sanitized hidden values while continuing to reject disallowed values with `submission/unknown-hidden-value`.

### React

- Order `multi`-mode `grid` row selections in `getState().answers` by `question.columns` order as `@nejcm/surveysmith-dom` already does; submitted payloads are unchanged.
- Build `multi` answers in `getState().answers` in display order (Other last) as `@nejcm/surveysmith-dom` does; submitted payloads are unchanged.
- Initial `@nejcm/surveysmith-react` adapter: `useSurvey`, `<Survey>`, renderers for all 15 question types, SSR/hydration, StrictMode safety, prefill/hidden-field handling, exit-hook support and the optional `onSurvey` callback exposing the core survey instance.

### Tooling

- Pin Bun and `@types/bun` to 1.5.0, refreshing the lockfile, README package sizes and the DOM tree-shake baseline.
