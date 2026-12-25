# Docs site

`bun run site` assembles the static documentation from `site/*.md`, `llms.txt` and `schema/v1.json` into `build/site/` for GitHub Pages. Its pages must build, link only to pages and headings that exist, and load cleanly at narrow and desktop widths.

## Sub-features

- `site-build` writes `build/site/` with every page, the schema, `llms.txt` and the logo from `assets/surveysmith.png` as `logo.png`.
- `site-links` resolves every relative link and fragment, checked by the docs test.
- `site-examples` compiles and runs every fenced example, checked by the docs test.
- `site-browser` loads every page under the project path with no errors, failed requests, axe violations in light or dark mode, or horizontal scroll.

## How to get to it (user POV)

- Run `bun run site` and open `build/site/index.html`, or serve the checkout with `bun e2e/server.ts` and open `http://127.0.0.1:4173/build/site/`.
- `.github/workflows/pages.yml` builds and deploys `build/site/` to GitHub Pages after `ci` passes on a push to `main`.

## Driving it with bun run site and Playwright

Preconditions:

- `doctor.sh` shows port 4173 free or held by this checkout.

- **Build and links.** Run `.claude/skills/verify-surveysmith/record.sh site-links -- bun run check`. Exit `0`; the docs test builds the site and checks links and examples.
- **Browser.** Run `bun run site`, then `.claude/skills/verify-surveysmith/record.sh site-browser -- bunx playwright test e2e/site.e2e.ts --project chromium-320 --project chromium-desktop --project webkit-320 --project webkit-desktop`. Exit `0` and `4 passed`.
- **Proof.** Both logs exit `0` at the same commit.

## Gotchas

- `site.e2e.ts` skips every project except `chromium-320`, `chromium-desktop`, `webkit-320` and `webkit-desktop`.
- It reads `build/site/`; run `bun run site` before it or it tests the last build.
