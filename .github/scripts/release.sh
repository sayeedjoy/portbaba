#!/usr/bin/env bash
# Cuts a release: bumps the four version files, commits, tags and pushes.
# Pushing the tag is what starts .github/workflows/release.yml.
#
#   pnpm release 0.2.0           # stable release
#   pnpm release 0.2.0-beta.1    # pre-release (the updater won't offer it)
set -euo pipefail

VERSION="${1:?usage: pnpm release <version>   e.g. pnpm release 0.2.0}"
VERSION="${VERSION#v}"
TAG="v$VERSION"
cd "$(dirname "$0")/../.."

fail() { echo "release: $*" >&2; exit 1; }

[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] ||
  fail "'$VERSION' is not a version. Use MAJOR.MINOR.PATCH, e.g. 0.2.0."
[[ "$(git branch --show-current)" == "main" ]] || fail "release from main."
[[ -z "$(git status --porcelain)" ]] || fail "the working tree has uncommitted changes."
git rev-parse -q --verify "refs/tags/$TAG" >/dev/null && fail "tag $TAG already exists."

git fetch --quiet origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] ||
  fail "local main differs from origin/main. Pull or push first."

bash .github/scripts/bump-version.sh "$VERSION"
git commit --quiet -am "chore(release): $TAG"
git tag -a "$TAG" -m "$TAG"

# Atomic: either both the bump commit and the tag land, or neither does.
git push --atomic origin main "$TAG"
echo "Pushed $TAG. Follow the build: https://github.com/sayeedjoy/portbaba/actions/workflows/release.yml"
