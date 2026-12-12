#!/usr/bin/env node
/**
 * Release docs check (SP-262). Usage: node tools/docs/check.mjs <tag> <package-version> <file>...
 * Fails when the tag does not match the package version or a guide is missing.
 */
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { versionStamp } from './version.mjs';
import { guidesToBuild } from './guides.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const [tag, pkgVersion, ...files] = process.argv.slice(2);
  try {
    const version = versionStamp(tag, pkgVersion);
    const guides = guidesToBuild(files);
    console.log(`docs ${version}: ${guides.join(', ')}`);
  } catch (e) {
    console.error('FAIL ' + e.message);
    process.exitCode = 1;
  }
}
