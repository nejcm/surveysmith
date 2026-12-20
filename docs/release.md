# Packaging and release

All five publishable packages (`@surveysmith/core`, `@surveysmith/dom`, `@surveysmith/react`, `@surveysmith/server`, `@surveysmith/cli`) stay on one lockstep version. The current pre-release version is **`0.1.0`**; `0.x` is not `1.0.0` (see [library-plan.md](library-plan.md) §5 and §9 Q7). Change every `packages/*/package.json` version together and keep the `@surveysmith/core` peer/dev ranges compatible with the new version.

Packages are ESM-only, scoped, MIT-licensed, public (`publishConfig.access: public`), and ship `dist/`, `LICENSE` and `package.json`. Declaration maps are not emitted (so declarations do not point at unpublished `src/`), and TypeScript build info lives outside `dist/` (`packages/<pkg>/tsconfig.tsbuildinfo`). `bun run build` cleans each `dist/` and its `tsconfig.tsbuildinfo` before rebuilding and forces declaration emit. `core`, `dom`, `server` and `react` keep an empty `dependencies` field; `dom`, `server` and `react` declare `@surveysmith/core` as a peer dependency with a semver range (`^0.1.0`), and `cli` depends on `@surveysmith/core`, `ajv` and `yaml`. Published manifests contain no `workspace:`, `file:` or `link:` protocol specifiers.

## Local checks

```sh
bun run release:check   # lockstep version and scoped names
bun run check           # gen, format, lint, typecheck, tests, size, deps
bun run knip            # unused files, exports and dependencies; CI runs it after check
bun run pack:check      # build, npm pack, manifest assertions, publint, attw
bun run pack:smoke      # pack, install in empty Bun and Node projects, import every entry, run the installed CLI
```

`pack:check` is a separate script rather than part of `bun run check` because it builds the packages, runs `npm pack` for each one, and invokes `publint --strict` and `attw --profile esm-only` against the tarballs. It asserts each packed `package.json` (including no `workspace:`, `file:` or `link:` protocols), that tarballs contain no `src`, tests, declaration maps or `tsconfig.tsbuildinfo`, that every exported target exists in the tarball, and that the CLI bin is executable with a node shebang. `bun test` also runs `scripts/pack-manifest.test.ts` against the source manifests and release-check failure cases.

`pack:smoke` packs all five tarballs and installs them into empty scratch projects under Bun and Node, imports `@surveysmith/core`, `/validate`, `/agent`, `/adapter`, `@surveysmith/dom`, `@surveysmith/server` and `@surveysmith/react`, and runs `surveysmith validate` on `examples/sample-survey/survey.yaml` from the installed bin under both runtimes. By default it runs the package managers with `--prefer-offline`, so a warm Bun and npm cache installs without contacting the registry while a cold cache can still resolve online. Add `-- --offline` to forbid all network access; that requires `react`, `ajv`, `yaml` and their transitive dependencies in both Bun and npm caches:

```sh
bun run pack:smoke -- --offline
```

The manual release smoke pass is `bun run pack:smoke`: pack all tarballs, install them into empty scratch projects under Bun and Node, import every public entry, and run `surveysmith validate` on the sample survey from the installed bin.

## Manual publish workflow

`.github/workflows/publish.yml` is `workflow_dispatch` only; it never runs on a push, pull request, tag or schedule, and it runs only from `main`. It has two jobs:

- `verify` has `contents: read` only and runs `release:check`, `bun run check`, `bun run pack:check` and `bun run pack:smoke` on Node 22 from `.node-version`.
- `publish` needs `verify`, is the only holder of `id-token: write`, and runs `bun install --frozen-lockfile` and `bun run build` on Node 24. Node 24 bundles npm `>= 11.5.1`, which supports trusted publishing, so the workflow does not install a floating global npm. Each package is published with:

```sh
npm publish --provenance --access public
```

The publish loop skips a package version that is already on npm, so a partially failed publish can be re-run safely. No `NPM_TOKEN` is used; provenance attestations come from the GitHub Actions OIDC token. If any verification fails, the publish job does not run.

## Setup and human gates (OPEN)

`nejcm/surveysmith` exists (currently private), Actions and Pages are enabled, and the docs site is live. The remaining publish gates require the owner's accounts and 2FA:

- **GitHub repository:** already created, pushed and using Actions; make it public before npm provenance publishing (`publish.yml` requires a public repository).
- **npm organization and 2FA:** create the `surveysmith` npm organization with 2FA enabled.
- **Bootstrap first publish (required before trusted publishing):** npm package settings and trusted-publisher configuration only exist after a package has been published at least once. Before the workflow can publish any of the five packages, the owner must publish **all five** packages once from a local checkout with their own npm 2FA, after `bun install --frozen-lockfile && bun run build` (packages have no `prepublishOnly` hook, so a missing `dist/` would publish an empty package), using `npm publish --access public` from each `packages/<pkg>` directory (do not pass `--provenance` locally: provenance requires a supported CI OIDC environment and `--provenance` fails outside CI). Either:
  1. For `0.0.x` placeholders, adjust every internal `^0.1.0` peer, dev and runtime range as well as package versions. Otherwise consumers require an unpublished core. Restore the ranges for `0.1.0`. Publish all five placeholders first, then configure trusted publishing for each package, then publish `0.1.0` through the `publish.yml` workflow; or
  2. Publish `0.1.0` for all five packages locally with 2FA (publish `core` before the packages that depend on or peer it), then configure trusted publishing for subsequent releases.
- **Trusted publisher setup:** once all five packages exist on npm, configure the GitHub Actions trusted publisher in the settings for each of `@surveysmith/core`, `@surveysmith/dom`, `@surveysmith/react`, `@surveysmith/server` and `@surveysmith/cli`: repository `nejcm/surveysmith`, workflow filename `publish.yml`, and the intended environment (none/default in this workflow). npm only accepts trusted publishing from that exact workflow file.
- **Publish `0.1.0`:** if it was not published locally during bootstrap, manually dispatch the `publish` workflow from `main`. Publishing is an irreversible, outward-facing action; it must be triggered manually. `npm publish --provenance` also requires the GitHub repository to be public.
- **Survey repo pin:** after the publish succeeds, pin the exact `0.1.0` version of the packages in the separate research survey repo (plan §9 Q7). Do not use a range there.

Owner decisions (2026-12-20): the first npm publish is deferred; public deployment of the sample survey, real Turnstile/Worker secrets and the 5-person trial are deferred (the sample survey is included in the repository docs and the docs site demo is live); the [manual screen-reader/device pass](a11y-checklist.md) is waived in favor of the automated accessibility checks recorded there. Still open: making the repository public before provenance publishing and private vulnerability reporting.

## Documentation site

Run `bun run site` to rebuild the packages and assemble `build/site/`. Serve that directory on localhost. The site uses relative paths and contains the v1 schema and local demos. No submit service is needed.

Pages uses **Settings → Pages → Build and deployment → GitHub Actions**. A push to main or a manual run of `pages.yml` on main builds and deploys just that directory. Verified on 2026-12-20 at commit 1589970: `curl -sI https://nejcm.github.io/surveysmith/schema/v1.json` returns HTTP 200 with `application/json`, and the site root returns HTTP 200.
