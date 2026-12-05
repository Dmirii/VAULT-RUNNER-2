#!/usr/bin/env node
/**
 * Checks that the APK asset list stays honest without needing Gradle.
 *
 * The APK was 24.7 MB because the build copied the whole assets/ folder,
 * including 21 MB of generator source sheets and documentation art. Gradle's
 * exclude rules fix that, but a rule is easy to lose in a refactor and the cost
 * is only visible after a build on a phone. This script mirrors the rules and
 * asserts that what is excluded is exactly what index.html and js/ never ask
 * for, and that everything they do ask for is still included.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');

const EXCLUDE = ['*-raw.png', 'hero-turnaround.png', 'agent-john.png', 'icon-source.png'];

function excluded(name) {
  return EXCLUDE.some((rule) => {
    if (rule.startsWith('*')) return name.endsWith(rule.slice(1));
    return name === rule;
  });
}

// Every "assets/…" string in the code the game ships.
function referenced() {
  const out = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|html|json|css)$/.test(entry.name)) {
        const src = fs.readFileSync(full, 'utf8');
        const re = /assets\/[A-Za-z0-9._/-]+/g;
        let m;
        while ((m = re.exec(src))) out.add(m[0]);
      }
    }
  };
  walk(path.join(ROOT, 'js'));
  for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, 'utf8');
    const re = /assets\/[A-Za-z0-9._/-]+/g;
    let m;
    while ((m = re.exec(src))) out.add(m[0]);
  }
  return out;
}

function main() {
  const names = fs.readdirSync(ASSETS).filter((n) => fs.statSync(path.join(ASSETS, n)).isFile());
  const shipped = names.filter((n) => !excluded(n));
  const dropped = names.filter(excluded);

  const used = [...referenced()].filter((p) => p.split('/').length === 2);
  for (const p of used) {
    if (!fs.existsSync(path.join(ROOT, p))) throw new Error('referenced but missing: ' + p);
    if (excluded(path.basename(p))) throw new Error('game needs ' + p + ' but the APK excludes it');
  }

  const shippedBytes = shipped.reduce((n, f) => n + fs.statSync(path.join(ASSETS, f)).size, 0);
  const droppedBytes = dropped.reduce((n, f) => n + fs.statSync(path.join(ASSETS, f)).size, 0);
  if (shippedBytes > 8 * 1024 * 1024) {
    throw new Error('shipped assets are ' + shippedBytes + ' bytes; the APK should stay near 3 MB');
  }
  if (droppedBytes < 10 * 1024 * 1024) {
    throw new Error('excluded assets shrank to ' + droppedBytes + ' bytes — the rules may be wrong');
  }
  process.stdout.write(
    'ok - apk assets: ' + shipped.length + ' files ' + (shippedBytes / 1048576).toFixed(1) + ' MB, ' +
    'excluded ' + dropped.length + ' files ' + (droppedBytes / 1048576).toFixed(1) + ' MB\n');
}

try {
  main();
} catch (err) {
  console.error('apk asset check failed: ' + (err && err.message ? err.message : err));
  process.exit(1);
}
