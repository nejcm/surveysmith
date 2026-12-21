# React adapter

`@nejcm/surveysmith-react` renders the same surveys with React: server rendering then hydration without warnings, StrictMode-safe navigation and submit, definition swaps, and the shared DOM specs rendered through the React fixture server.

## Sub-features

- `react-hydrate` hydrates server markup without warnings for every question type.
- `react-strict` fires navigation and submit once in StrictMode.
- `react-swap` resets on a definition change and keeps state on an identical clone.
- `react-shared` passes the shared specs (paths, errors, types, ARIA, exit) rendered by React.

## How to get to it (user POV)

- Open `http://127.0.0.1:4173/packages/react/demo/?ssr=1` after starting `bun e2e/server.ts`.
- The `*-react-*` projects point the shared specs at `127.0.0.1:4174`, where `E2E_REACT_FIXTURE=1` serves React-rendered fixtures.

## Driving it with Playwright

Preconditions:

- `bun run check` exits `0`.
- `doctor.sh` shows ports 4173 and 4174 free or held by this checkout.

- **Smoke.** Run `.claude/skills/verify-surveysmith/record.sh react-smoke -- bunx playwright test e2e/react-smoke.e2e.ts --project chromium-desktop --project webkit-desktop`. Exit `0` and `N passed`.
- **Shared specs.** Run `.claude/skills/verify-surveysmith/record.sh react-shared -- bunx playwright test <spec files> --project chromium-react-desktop --project webkit-react-desktop`. Exit `0` and `N passed`. Add `chromium-react-320`, `chromium-react-375`, `chromium-react-zoom-200`, `webkit-react-320` and `webkit-react-375` for layout changes.
- **Proof.** Both logs end in `N passed` with the projects named.

## Gotchas

- `react-smoke.e2e.ts` runs on the plain projects, not the `*-react-*` ones; the React projects ignore it and `example.e2e.ts`.
- The React projects skip the two DOM-only tests about host-injected nodes and same-tag replacement.
- Usage is documented in [docs/react.md](../../../../docs/react.md).
