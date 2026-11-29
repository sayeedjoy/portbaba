#!/usr/bin/env node
// Cuts a release: bumps the four version files, commits, tags and pushes.
// Pushing the tag is what starts .github/workflows/release.yml.
//
//   pnpm release 0.2.0           # stable release
//   pnpm release 0.2.0-beta.1    # pre-release (the updater won't offer it)
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { VERSION_PATTERN, bumpVersion } from "./bump-version.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function git(...args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

const version = process.argv[2]?.replace(/^v/, "");
if (!version) fail("usage: pnpm release <version>   e.g. pnpm release 0.2.0");
if (!VERSION_PATTERN.test(version)) {
  fail(`"${version}" is not a version. Use MAJOR.MINOR.PATCH, e.g. 0.2.0.`);
}
const tag = `v${version}`;

if (git("branch", "--show-current") !== "main") fail("release from main.");
if (git("status", "--porcelain")) fail("the working tree has uncommitted changes.");
if (git("tag", "--list", tag)) fail(`tag ${tag} already exists.`);

git("fetch", "--quiet", "origin", "main");
if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) {
  fail("local main differs from origin/main. Push or pull first.");
}

bumpVersion(version);
git("commit", "--quiet", "-am", `chore(release): ${tag}`);
git("tag", "-a", tag, "-m", tag);

// Atomic: either both the bump commit and the tag land on origin, or neither does.
execFileSync("git", ["push", "--atomic", "origin", "main", tag], { cwd: ROOT, stdio: "inherit" });
console.log(
  `Pushed ${tag}. Follow the build: https://github.com/sayeedjoy/portbaba/actions/workflows/release.yml`,
);
