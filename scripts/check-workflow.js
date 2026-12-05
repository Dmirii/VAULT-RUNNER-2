#!/usr/bin/env node
/**
 * Checks that every workflow file is valid YAML before GitHub has to find out.
 *
 * Why this exists: a single unquoted colon inside a `run:` one-liner broke the
 * whole APK workflow, and the only report was a red cross on a three-second run
 * with no log. That is an expensive way to learn about a missing pair of quotes.
 *
 * The YAML parser is optional (this repo has no runtime dependencies): without
 * `yaml` or `js-yaml` installed the check skips with a note, exactly like the
 * icon comparator does without a canvas.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, '.github', 'workflows');

function loadYaml() {
  for (const name of ['yaml', 'js-yaml']) {
    try {
      const mod = require(name);
      return mod.parse || mod.load;
    } catch (e) { /* try the next one */ }
  }
  return null;
}

function main() {
  if (!fs.existsSync(DIR)) return 'no workflows';
  const files = fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f));
  if (!files.length) return 'no workflows';
  const parse = loadYaml();
  if (!parse) {
    process.stdout.write('ok - workflows not parsed (no yaml parser available)\n');
    return 'skipped';
  }
  for (const f of files) {
    const full = path.join(DIR, f);
    const src = fs.readFileSync(full, 'utf8');
    let doc;
    try {
      doc = parse(src);
    } catch (e) {
      throw new Error(f + ': ' + e.message.split('\n')[0]);
    }
    if (!doc || !doc.jobs || !Object.keys(doc.jobs).length) {
      throw new Error(f + ': no jobs defined');
    }
    // A job without steps cannot do anything; this is what a mis-indented step
    // turns into once the YAML is valid but the structure is not.
    for (const [id, job] of Object.entries(doc.jobs)) {
      if (!Array.isArray(job.steps) || !job.steps.length) {
        throw new Error(f + ': job "' + id + '" has no steps');
      }
      for (const step of job.steps) {
        if (!step.name && !step.uses) {
          throw new Error(f + ': job "' + id + '" has a step with no name and no action');
        }
      }
    }
  }
  process.stdout.write('ok - ' + files.length + ' workflow(s) parse\n');
  return 'ok';
}

try {
  main();
} catch (err) {
  console.error('workflow check failed: ' + (err && err.message ? err.message : err));
  process.exit(1);
}
