# Releasing

Releases are cut from `main` by `.github/workflows/publish.yml` after the `ci` workflow succeeds for a push, or when the workflow is dispatched manually from `main`. `scripts/release.ts` is a zero-dependency Bun script; it commits the release locally before CI verifies and pushes it.

## Lifecycle

1. A push to `main` finishes `ci` with success. The `version` job checks out that commit with full history and no stored Git credential. A manual dispatch fails unless `ci` passed on `HEAD`, except to retry publishing a `HEAD` that is already tagged.
2. For `workflow_run` events, the job exits without output when `origin/main` is newer than the CI run's head commit or when the head commit is already a `chore(release): v...` commit. This makes older queued CI runs no-ops and stops release commits from triggering another release.
3. `bun run release` finds the last reachable stable `vX.Y.Z` tag with `git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*'` (which must match the lockstep manifest version) and reads non-merge commits in `tag..HEAD` touching `packages/` or `schema/`. Commits outside those paths, including docs and example-only commits, never cut a release.
4. The script chooses the next version, updates the five publishable `package.json` manifests and their `@nejcm/surveysmith-core` ranges, runs `bun install --lockfile-only`, checks that the `bun.lock` diff contains only the expected version and range lines, cuts `CHANGELOG.md`, formats it with `oxfmt`, makes the `chore(release): v<version>` commit and creates the annotated tag `v<version>`.
5. The `version` job verifies the release commit with a frozen install, `release:check`, `format:check`, `pack:check` and `pack:smoke`, and hands the commit to the `push` job as a git bundle.
6. The `push` job checks that the bundle is one release commit on the tested commit and changes only the changelog and version numbers in the lockfile and package manifests, then pushes it and the tag together with `git push --atomic`. That push starts `ci` on the release commit; the `publish` run that follows it does nothing.
7. The `build` job checks out the tag, builds and packs the packages. It has no publishing rights.
8. The `publish` job publishes the tarballs for `core`, `dom`, `react`, `server` and `cli` in that order with npm trusted publishing (OIDC, no `NPM_TOKEN`), skipping any package version already on npm. It then creates a GitHub release from the matching `CHANGELOG.md` section, skipping creation if the release already exists.

## Repository settings the workflow relies on

- The `main` ruleset requires `ci-ok` and an up-to-date branch. The release commit has no check yet when it is pushed, so deploy keys are a bypass actor. Every deploy key on the repository can bypass the rule; keep the release key the only one.
- The `release` environment is limited to `main` and holds the write deploy key as `RELEASE_DEPLOY_KEY`. To rotate it, generate a new key pair, add the public half as a write deploy key, replace the secret and delete the old key.
- The `npm` environment is limited to `main`. Each package's trusted publisher should name it, so a `publish.yml` edited on another branch cannot publish. npm cannot edit a connection, only delete and recreate it: do that just before a release, allow `npm publish` (new connections allow only `npm stage publish` by default), and publish within 2 days or the connection expires. If publishing fails, fix the connection and re-run the failed `publish` job.
- A `v*` tag ruleset blocks moving or deleting release tags.

## Commit to version rules

Commit headers must use Conventional Commits, such as `feat(core): ...`, `fix(server)!: ...` or `docs: ...`. A break is either `!` before the colon or a `BREAKING CHANGE:` or `BREAKING-CHANGE:` footer.

For `0.x` versions a breaking change and a feature both bump the minor version, while `fix`, `perf` and `revert` bump the patch version. Breaking changes never auto-cut `1.0.0`; call it out manually with the `release-as` override. Types such as `docs`, `chore`, `ci`, `test`, `style`, `build` and `refactor` alone do not release unless marked breaking.

For `1.0.0` and later, a breaking change bumps major, a feature bumps minor, and `fix`, `perf` and `revert` bump patch. Other types alone do not release unless marked breaking.

A manual override is available through the `workflow_dispatch` input `release-as`, the `--release-as <version>` flag or the `RELEASE_AS` environment variable. It must be a stable semver `major.minor.patch` greater than the current lockstep version (no leading zeros or prereleases), and works even when there are no releasable commits, for example `release-as: 1.0.0`. An existing target tag is an error.

## Changelog policy

Edit the `## Unreleased` section of `CHANGELOG.md` in the same pull request as each user-facing change and keep it current. The release script renames that heading to `## [X.Y.Z](https://github.com/nejcm/surveysmith/compare/vPrevious...vX.Y.Z) - YYYY-MM-DD` and inserts a fresh empty `## Unreleased` above it. If the Unreleased body is empty, the script generates the release body from the releasable commits grouped under Breaking Changes, Features, Bug Fixes and Performance with short commit links.

Run `bun run release -- --dry-run` to print the next version, bump reason and changelog section without writing manifests, `bun.lock`, `CHANGELOG.md`, commits or tags. It still requires a baseline tag matching the lockstep manifest version. A real release refuses to run when the working tree is dirty; commit or stash first.

## First release bootstrap

The repository currently has no published packages and no `v*` tag. Until a baseline tag exists, the `version` job fails with an instruction to create one.

Bootstrap is manual and deliberate. Claim the `@nejcm` npm scope or organization and publish the initial `0.1.0` packages manually from each `packages/*` directory with public access because npm trusted publishing can only be attached to packages that already exist. Then configure npm trusted publishing for each package with the repository `nejcm/surveysmith`, workflow filename `publish.yml` (filename only), and direct `npm publish` allowed. Finalize the `0.1.0` changelog entry manually, then create and push an annotated baseline tag on the commit whose manifests are all `0.1.0`, for example `git tag -a v0.1.0 -m v0.1.0` followed by `git push origin v0.1.0`. Before any release, the latest `v*` tag must match the lockstep manifest version. After the baseline exists, package or schema changes merged to `main` release automatically on the next successful `ci` run.

## Recovery

If the `version` or `push` job fails, nothing is on the remote: fix the cause and re-run the failed job, or dispatch the workflow on `main`. If the push succeeded but building or publishing failed, re-run the failed jobs; the packed tarballs are kept for 7 days, after which dispatch the workflow while `HEAD` is still the release commit. Re-running or dispatching on `main` is safe: when there are no releasable commits since the last tag and `HEAD` already points at a `v*` tag, the script outputs no new tag and the workflow reuses the tag at `HEAD` so publishing resumes idempotently. Already published npm versions and existing GitHub releases are skipped.

Pull requests from forks and branch pushes do not trigger the release workflow until they are merged to `main`.
