# Styling

Import `@surveysmith/dom/styles.css` or `@surveysmith/react/styles.css` once. Both expose the same [stylesheet](../packages/dom/src/styles.css). Rules live in `sv.base` and `sv.theme` layers. Use unlayered CSS to override them.

`.sv-root { --sv-radius: 1rem; --sv-space-4: 1.25rem; }` changes corners and spacing. Pair `--sv-color-accent` with `--sv-color-accent-text` and check contrast in dark mode. Keep focus outlines visible and respect reduced motion.

## Stable selectors

Both adapters export `SV_CLASS` and `SV_ATTR`. Target `.sv-question` via `SV_CLASS.question` and `[data-sv-id="again"]` via `SV_ATTR.id`. Use `data-sv-type` for all questions of one type. Avoid selectors based on child order since branching changes it.

For a completely custom theme, omit the stylesheet and set `unstyled` to true. The root gets `sv-unstyled` and keeps its class and data hooks.

[See the default theme](quick-start.md#mount-the-form)
