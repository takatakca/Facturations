'use strict';

// Static guard over .github/workflows/*.yml (text heuristics, no YAML parser, no network, no database).
// Goal: CI workflows stay least-privilege, pinned and bounded, and the live production probe never
// runs on a pull request. A heuristic: it does not replace reviewing workflow changes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '.github', 'workflows');

function stripComments(text) {
  return text.split('\n').map((line) => line.replace(/(^|\s)#.*$/, '')).join('\n');
}

// Returns problems found in one workflow's text.
function auditWorkflow(name, raw) {
  const text = stripComments(raw);
  const problems = [];

  if (/pull_request_target/.test(text)) problems.push(`${name}: pull_request_target is forbidden`);

  // Top-level permissions block: must exist and grant only contents: read.
  const perm = text.match(/^permissions:\s*\n((?:[ \t]+.*\n?)+)/m);
  if (!perm) {
    problems.push(`${name}: missing top-level permissions block`);
  } else {
    const entries = perm[1].split('\n').map((l) => l.trim()).filter(Boolean);
    for (const entry of entries) {
      if (entry !== 'contents: read') problems.push(`${name}: permission beyond contents: read (${entry})`);
    }
  }
  if (/^\s*permissions:\s*(write-all|read-all)\s*$/m.test(text)) problems.push(`${name}: blanket permissions`);

  // Every `uses:` pinned by a full 40-hex commit SHA (local ./ actions excepted).
  for (const m of text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
    const ref = m[1];
    if (ref.startsWith('./')) continue;
    if (!/@[0-9a-f]{40}$/.test(ref)) problems.push(`${name}: action not pinned by commit SHA (${ref})`);
  }

  // Every job has a timeout.
  const jobsAt = text.search(/^jobs:\s*$/m);
  if (jobsAt === -1) {
    problems.push(`${name}: no jobs block`);
  } else {
    const jobsText = text.slice(jobsAt).split('\n').slice(1).join('\n');
    const parts = jobsText.split(/^ {2}(?=[A-Za-z0-9_-]+:\s*$)/m).filter((p) => /^[A-Za-z0-9_-]+:/.test(p));
    if (parts.length === 0) problems.push(`${name}: no job found`);
    for (const part of parts) {
      const id = part.match(/^([A-Za-z0-9_-]+):/)[1];
      if (!/timeout-minutes:\s*\d+/.test(part)) problems.push(`${name}: job ${id} has no timeout-minutes`);
    }
  }

  // No secrets referenced: CI must work without any credential.
  if (/\$\{\{\s*secrets\./.test(text)) problems.push(`${name}: references secrets.*`);

  // Checkout must not persist the token.
  for (const m of text.matchAll(/uses:\s*actions\/checkout@[^\n]*\n((?:[ \t]+.*\n?)*)/g)) {
    if (!/persist-credentials:\s*false/.test(m[1])) problems.push(`${name}: checkout without persist-credentials: false`);
  }

  return problems;
}

// The live probe step (npm run ops:verify-production) must sit in a job excluded from pull requests
// and pushes must be restricted to main and explicit paths.
function liveProbeProblems(name, raw) {
  const text = stripComments(raw);
  const problems = [];
  if (!/ops:verify-production/.test(text)) return problems;
  // A push trigger is tolerated only when scoped to main AND to explicit paths (served-SHA proof after
  // probe changes, #298). A bare or unscoped push trigger stays forbidden.
  const pushAt = text.search(/^ {2}push:/m);
  if (pushAt >= 0) {
    const block = text.slice(pushAt).split('\n').slice(1);
    const end = block.findIndex((l) => /^ {2}\S/.test(l) || /^\S/.test(l));
    const pushBlock = (end < 0 ? block : block.slice(0, end)).join('\n');
    if (!/branches:\s*\[main\]/.test(pushBlock) || !/^ {4}paths:/m.test(pushBlock)) {
      problems.push(`${name}: live probe workflow triggers on push`);
    }
  }
  const jobsAt = text.search(/^jobs:\s*$/m);
  const jobsText = text.slice(jobsAt).split('\n').slice(1).join('\n');
  const parts = jobsText.split(/^ {2}(?=[A-Za-z0-9_-]+:\s*$)/m).filter((p) => /^[A-Za-z0-9_-]+:/.test(p));
  for (const part of parts) {
    if (/ops:verify-production/.test(part) && !/if:\s*github\.event_name\s*!=\s*'pull_request'/.test(part)) {
      problems.push(`${name}: live probe job lacks a non-pull_request condition`);
    }
  }
  return problems;
}

const files = fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).sort();

test('workflow files are present', () => {
  assert.ok(files.length >= 5, `expected at least 5 workflows, found ${files.length}`);
});

for (const file of files) {
  test(`workflow ${file}: least privilege, pinned, bounded, secret-free`, () => {
    const problems = auditWorkflow(file, fs.readFileSync(path.join(DIR, file), 'utf8'));
    assert.deepEqual(problems, []);
  });
}

test('live production probe excludes pull requests and limits pushes to main and explicit paths', () => {
  let seen = 0;
  for (const file of files) {
    const raw = fs.readFileSync(path.join(DIR, file), 'utf8');
    if (/ops:verify-production/.test(raw)) seen += 1;
    assert.deepEqual(liveProbeProblems(file, raw), []);
  }
  assert.ok(seen >= 1, 'expected a workflow running ops:verify-production');
});

test('the public job requires main and binds the workflow SHA directly to the probe', () => {
  const raw = stripComments(fs.readFileSync(path.join(DIR, 'production-readonly-proof.yml'), 'utf8'));
  const job = raw.split(/^  public-https-and-readiness:\s*$/m)[1]?.split(/^  \S/m)[0];
  assert.ok(job);
  assert.match(job, /^    if: github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'\s*$/m);
  assert.match(job, /^          FACTURATIONS_EXPECTED_SHA: \$\{\{ github\.sha \}\}\n        run: npm run ops:verify-production\s*$/m);
});

test('detector is not vacuous: bad workflows are flagged', () => {
  const bad = [
    'name: x\non: pull_request_target\njobs:\n  a:\n    runs-on: ubuntu-24.04\n    steps:\n      - uses: actions/checkout@v4\n',
    'name: x\non: push\npermissions:\n  contents: write\njobs:\n  a:\n    timeout-minutes: 5\n    steps:\n      - run: echo ${{ secrets.TOKEN }}\n',
    'name: x\non: push\npermissions: write-all\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262\n',
  ];
  for (const text of bad) assert.ok(auditWorkflow('bad.yml', text).length >= 2, text);
  const probeBad = 'on:\n  push:\njobs:\n  p:\n    steps:\n      - run: npm run ops:verify-production\n';
  assert.ok(liveProbeProblems('probe.yml', probeBad).length >= 2);
});

test('detector accepts a compliant workflow', () => {
  const good = [
    'name: ok',
    'on:',
    '  pull_request:',
    'permissions:',
    '  contents: read',
    'jobs:',
    '  t:',
    '    runs-on: ubuntu-24.04',
    '    timeout-minutes: 5',
    '    steps:',
    '      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # pinned',
    '        with:',
    '          persist-credentials: false',
    '',
  ].join('\n');
  assert.deepEqual(auditWorkflow('ok.yml', good), []);
});
