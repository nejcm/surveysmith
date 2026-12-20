# Styling

Two built-in themes ship for both adapters: the default in `styles.css` and the opt-in Aurora in `themes/aurora.css`. Import `@surveysmith/dom/styles.css` or `@surveysmith/react/styles.css` once for the default; both expose the same [stylesheet](../packages/dom/src/styles.css). Rules live in `sv.base` and `sv.theme` layers. Use unlayered CSS to override them.

The default theme uses zinc surfaces, ink buttons, indigo selection and focus accents, and automatic dark mode. [Aurora](#aurora-theme) layers a lavender-to-peach wash, rounded surfaces, layered borders and shadows, and pill buttons over the same base; it also follows the system color scheme.

`.sv-root { --sv-radius: 1rem; --sv-space-4: 1.25rem; }` changes corners and spacing. Use `--sv-color-line` for the card edge and dividers, and `--sv-color-border` for input borders.

Pair `--sv-color-accent` and `--sv-color-accent-hover` with `--sv-color-accent-text` for primary buttons. `--sv-color-focus` sets focus outlines, native selections, selected option borders and error summary links. Check contrast against both the card and error background in light and dark modes. Keep focus outlines visible and respect reduced motion.

## Aurora theme

Aurora is the second built-in theme. It adds a lavender-to-peach wash, rounded controls, layered borders and shadows, pill buttons and violet selections. It follows the system light or dark preference. Import the default stylesheet first so Aurora can override it in the same `sv.theme` layer.

```ts
import '@surveysmith/dom/styles.css';
import '@surveysmith/dom/themes/aurora.css';
```

For React, import `@surveysmith/react/styles.css` followed by `@surveysmith/react/themes/aurora.css`.

## Stable selectors

Both adapters export `SV_CLASS` and `SV_ATTR`. Target `.sv-question` via `SV_CLASS.question` and `[data-sv-id="again"]` via `SV_ATTR.id`. Use `data-sv-type` for all questions of one type. Avoid selectors based on child order since branching changes it.

For a completely custom theme, omit the stylesheet and set `unstyled` to true. The root gets `sv-unstyled` and keeps its class and data hooks.

[See the default theme](quick-start.md#mount-the-form)
