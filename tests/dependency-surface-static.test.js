'use strict';

// Static guard over the dependency surface (no network, no database). The product keeps a tiny,
// pinned, install-script-free supply chain: any new dependency or child-process use must be a
// deliberate, reviewed change to the allowlists below.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const RUNTIME_ALLOWED = ['nodemailer', 'pg'];
const DEV_ALLOWED = ['smtp-server'];
// Optional browser driver loaded lazily by two repo smoke scripts only (not a declared dependency).
const SCRIPT_ONLY_MODULES = { playwright: ['browser-smoke-reports.js', 'browser-smoke-quotes.js'] };
// src/ files reviewed to spawn a child process (local OCR binary, fixed argv).
const CHILD_PROCESS_SRC_ALLOWED = ['receipt-ocr.js'];
const BAD_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'prepack'];

function auditPackage(pkg) {
  const problems = [];
  const runtime = Object.keys(pkg.dependencies || {});
  const dev = Object.keys(pkg.devDependencies || {});
  for (const name of runtime) if (!RUNTIME_ALLOWED.includes(name)) problems.push(`unreviewed runtime dependency ${name}`);
  for (const name of dev) if (!DEV_ALLOWED.includes(name)) problems.push(`unreviewed dev dependency ${name}`);
  for (const [name, spec] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    if (/^(git|github|file|link|https?):|\//.test(spec)) problems.push(`non-registry specifier for ${name}: ${spec}`);
  }
  for (const key of Object.keys(pkg.scripts || {})) if (BAD_SCRIPTS.includes(key)) problems.push(`lifecycle script ${key}`);
  if (pkg.optionalDependencies) problems.push('optionalDependencies present');
  return problems;
}

function auditLock(lock, pkg) {
  const problems = [];
  const root = lock.packages[''] || {};
  if (JSON.stringify(root.dependencies || {}) !== JSON.stringify(pkg.dependencies || {})) problems.push('lock root dependencies differ from package.json');
  if (JSON.stringify(root.devDependencies || {}) !== JSON.stringify(pkg.devDependencies || {})) problems.push('lock root devDependencies differ from package.json');
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!key) continue;
    if (!entry.integrity) problems.push(`${key}: no integrity hash`);
    if (!entry.resolved || new URL(entry.resolved).host !== 'registry.npmjs.org' || !entry.resolved.startsWith('https://')) problems.push(`${key}: not resolved from https://registry.npmjs.org`);
    if (entry.hasInstallScript) problems.push(`${key}: has an install script`);
  }
  return problems;
}

function externalRequires(text) {
  return [...text.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1])
    .filter((id) => !id.startsWith('.') && !id.startsWith('node:'));
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));

test('package.json: only reviewed dependencies, registry specifiers, no lifecycle scripts', () => {
  assert.deepEqual(auditPackage(pkg), []);
});

test('package-lock.json: mirrors package.json, registry-only, integrity on every entry, no install scripts', () => {
  assert.ok(Object.keys(lock.packages).length > 1);
  assert.deepEqual(auditLock(lock, pkg), []);
});

test('app.js and src/ load only node: built-ins, relative files or declared runtime dependencies', () => {
  const files = ['app.js', ...fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`)];
  const problems = [];
  for (const file of files) {
    for (const id of externalRequires(fs.readFileSync(path.join(ROOT, file), 'utf8'))) {
      if (!RUNTIME_ALLOWED.includes(id)) problems.push(`${file} requires ${id}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('scripts/ load only declared packages, plus lazily the reviewed browser driver', () => {
  const dir = path.join(ROOT, 'scripts');
  const problems = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    for (const id of externalRequires(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      const ok = RUNTIME_ALLOWED.includes(id) || DEV_ALLOWED.includes(id) || (SCRIPT_ONLY_MODULES[id] || []).includes(f);
      if (!ok) problems.push(`scripts/${f} requires ${id}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('child_process is used in src/ only by reviewed files', () => {
  const problems = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter((n) => n.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
    if (/node:child_process|['"]child_process['"]/.test(text) && !CHILD_PROCESS_SRC_ALLOWED.includes(f)) problems.push(`src/${f} uses child_process`);
  }
  assert.deepEqual(problems, []);
});

test('detectors are not vacuous', () => {
  assert.ok(auditPackage({ dependencies: { left: '1.0.0' } }).length >= 1);
  assert.ok(auditPackage({ dependencies: { pg: 'github:x/y' } }).length >= 1);
  assert.ok(auditPackage({ scripts: { postinstall: 'node x' } }).length >= 1);
  assert.ok(auditPackage({ optionalDependencies: { pg: '1' } }).length >= 1);
  const badLock = { packages: { '': { dependencies: { pg: '1' } }, 'node_modules/a': { resolved: 'http://evil.test/a.tgz', hasInstallScript: true } } };
  assert.ok(auditLock(badLock, { dependencies: { pg: '2' } }).length >= 4);
  assert.deepEqual(externalRequires("const a = require('node:fs'); const b = require('./x'); const c = require('left-pad');"), ['left-pad']);
});
