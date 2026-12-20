# Changelog

## Unreleased

### Core

- No core API changes were required by the React adapter.
- Fix hidden-field allow-list enforcement in `createSurvey`: drop undeclared, empty or disallowed `hidden` values when `field.values` is defined, and resolve `validateSubmission` paths and validators with sanitized hidden values while continuing to reject disallowed values with `submission/unknown-hidden-value`.

### React

- Initial `@surveysmith/react` adapter: `useSurvey`, `<Survey>`, renderers for all 15 question types, SSR/hydration, StrictMode safety, prefill/hidden-field handling, exit-hook support and the optional `onSurvey` callback exposing the core survey instance.
