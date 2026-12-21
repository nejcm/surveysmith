# Styling

Two built-in themes ship for both adapters: the default in `styles.css` and the opt-in Aurora in `themes/aurora.css`. Import `@nejcm/surveysmith-dom/styles.css` or `@nejcm/surveysmith-react/styles.css` once for the default; both expose the same [stylesheet](../packages/dom/src/styles.css). Rules live in `sv.base` and `sv.theme` layers. Use unlayered CSS to override them.

The default theme uses zinc surfaces, ink buttons, indigo selection and focus accents, and automatic dark mode. [Aurora](#aurora-theme) uses warm neutral surfaces and indigo primary buttons. Both themes follow the system color scheme.

## Customize with CSS variables

You don't need to write a whole stylesheet to restyle a survey. Keep the bundled stylesheet and override the variables you want on `.sv-root` in unlayered CSS. Every color, spacing step and radius in both themes comes from these variables.

```css
@import '@nejcm/surveysmith-dom/styles.css';

.sv-root {
  --sv-font-family: 'Inter', system-ui, sans-serif;
  --sv-color-accent: #0f766e;
  --sv-color-accent-hover: #115e59;
  --sv-color-focus: #0f766e;
  --sv-radius: 1rem;
  --sv-space-4: 1.25rem;
}

@media (prefers-color-scheme: dark) {
  .sv-root {
    --sv-color-accent: #5eead4;
    --sv-color-accent-hover: #99f6e4;
    --sv-color-accent-text: #042f2e;
    --sv-color-focus: #5eead4;
  }
}
```

Unlayered rules win over the built-in dark palette as well, so a color you set outside a media query applies in both light and dark mode. To keep dark mode working, redefine each color you change inside your own `prefers-color-scheme: dark` block, as above.

| Variable                                                 | Controls                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `--sv-font-family`, `--sv-font-size`, `--sv-line-height` | Typography                                                                      |
| `--sv-color-bg`                                          | Card background                                                                 |
| `--sv-color-surface`                                     | Option rows, inputs and other raised surfaces                                   |
| `--sv-color-text`, `--sv-color-muted`                    | Body text and secondary text such as descriptions                               |
| `--sv-color-line`                                        | Card edge and dividers                                                          |
| `--sv-color-border`                                      | Input borders                                                                   |
| `--sv-color-accent`, `--sv-color-accent-hover`           | Primary button background and its hover state                                   |
| `--sv-color-accent-text`                                 | Primary button text                                                             |
| `--sv-color-focus`                                       | Focus outlines, native selections, selected option borders, error summary links |
| `--sv-color-error`, `--sv-color-error-bg`                | Error text and the error summary background                                     |
| `--sv-color-prefill`, `--sv-color-prefill-bg`            | Prefilled-answer marker and notice                                              |
| `--sv-space-1` … `--sv-space-5`                          | Spacing scale, smallest to largest                                              |
| `--sv-radius`, `--sv-border-width`                       | Corner radius and border width                                                  |
| `--sv-control-size`, `--sv-touch-target`                 | Checkbox and radio size, and the minimum hit area for controls                  |

Check contrast against both the card and error background in light and dark modes. Keep focus outlines visible and respect reduced motion.

## Make your own theme

A theme is a stylesheet that sets these variables, plus any extra rules, inside the `sv.theme` layer. Import it right after `@nejcm/surveysmith-dom/styles.css` (or the React equivalent), the same way Aurora is loaded. Because it stays in the layer, your app's unlayered CSS can still override it.

```css
/* my-theme.css */
@layer sv.theme {
  .sv-root {
    --sv-color-bg: #fdf6e3;
    --sv-color-text: #073642;
    --sv-color-accent: #b58900;
    --sv-color-accent-text: #002b36;
  }

  @media (prefers-color-scheme: dark) {
    .sv-root {
      --sv-color-bg: #002b36;
      --sv-color-text: #eee8d5;
    }
  }
}
```

The packaged `themes/aurora.css` is a complete example to copy from.

## Aurora theme

Aurora pairs layered borders and soft shadows with pill-shaped buttons. Next and Submit use indigo. Selections and focus rings use charcoal in light mode and ivory in dark mode. Import the default stylesheet first so Aurora can override it in the same `sv.theme` layer.

```ts
import '@nejcm/surveysmith-dom/styles.css';
import '@nejcm/surveysmith-dom/themes/aurora.css';
```

For React, import `@nejcm/surveysmith-react/styles.css` followed by `@nejcm/surveysmith-react/themes/aurora.css`.

## Stable selectors

Both adapters export `SV_CLASS` and `SV_ATTR`. Target `.sv-question` via `SV_CLASS.question` and `[data-sv-id="again"]` via `SV_ATTR.id`. Use `data-sv-type` for all questions of one type. Avoid selectors based on child order since branching changes it.

For a completely custom theme, omit the stylesheet and set `unstyled` to true. The root gets `sv-unstyled` and keeps its class and data hooks.

[See the default theme](quick-start.md#mount-the-form)
