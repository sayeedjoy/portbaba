#!/usr/bin/env node
// Sets the app version in the four files that have to agree. Tauri reads
// tauri.conf.json, cargo reads Cargo.toml, and Cargo.lock has to follow or the
// next build rewrites it and leaves the tree dirty.
//
//   node .github/scripts/bump-version.mjs 0.2.0
//
// Node rather than bash + sed: it runs the same on Windows, macOS and Linux,
// locally and on every CI runner, with no shell or sed dialect to worry about.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Rewrites one file, keeping its line endings, and fails loudly if nothing matched. */
function edit(path, change) {
  const file = join(ROOT, path);
  const before = readFileSync(file, "utf8");
  const eol = before.includes("\r\n") ? "\r\n" : "\n";
  const after = change(before.replace(/\r\n/g, "\n"));
  if (after === null) throw new Error(`Could not find the version in ${path}.`);
  writeFileSync(file, after.replace(/\n/g, eol));
}

export function bumpVersion(version) {
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(`"${version}" is not a version. Use MAJOR.MINOR.PATCH, e.g. 0.2.0.`);
  }

  for (const path of ["package.json", "src-tauri/tauri.conf.json"]) {
    edit(path, (text) => {
      const config = JSON.parse(text);
      config.version = version;
      return JSON.stringify(config, null, 2) + "\n";
    });
  }

  // Only the [package] table, so a dependency's own `version =` is never touched.
  edit("src-tauri/Cargo.toml", (text) => {
    const section = /^\[package\]\n(?:(?!\[).*\n)*/m.exec(text);
    if (!section || !/^version = ".*"$/m.test(section[0])) return null;
    const updated = section[0].replace(/^version = ".*"$/m, `version = "${version}"`);
    return text.slice(0, section.index) + updated + text.slice(section.index + section[0].length);
  });

  // The lockfile entry is the version line right after our package's name.
  edit("src-tauri/Cargo.lock", (text) => {
    const pattern = /^(name = "portbaba"\nversion = )".*"$/m;
    return pattern.test(text) ? text.replace(pattern, `$1"${version}"`) : null;
  });
}

// Run directly (not imported by release.mjs).
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2]?.replace(/^v/, "");
  if (!version) {
    console.error("usage: node .github/scripts/bump-version.mjs <version>");
    process.exit(1);
  }
  try {
    bumpVersion(version);
  } catch (error) {
    console.error(`bump-version: ${error.message}`);
    process.exit(1);
  }
}
