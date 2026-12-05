#!/usr/bin/env node
/**
 * Prints the version an APK built from this checkout would carry.
 *
 * The CI reads the same two places, and getting them out of sync is exactly the
 * bug that made every build since 3.5.0 ship as "1.1.0 / code 2": the APK was
 * stamped from a workflow default instead of from the repository.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
const code = (gradle.match(/findProperty\('versionCode'\) \?: '(\d+)'/) || [, ''])[1];
const name = (gradle.match(/findProperty\('versionName'\) \?: '([^']+)'/) || [, ''])[1];

if (!code) {
  console.error('android/app/build.gradle has no versionCode default');
  process.exit(1);
}
if (name !== pkg.version) {
  console.error('version name mismatch: package.json ' + pkg.version + ' vs build.gradle ' + name);
  process.exit(1);
}
if (!/^\d+$/.test(code) || !/^\d+\.\d+\.\d+$/.test(name)) {
  console.error('bad version: name "' + name + '" code "' + code + '"');
  process.exit(1);
}
console.log(name + ' / ' + code);
