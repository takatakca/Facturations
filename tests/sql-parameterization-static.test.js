'use strict';

// Static guard against SQL built from data (text heuristics, no database, no network).
// Values must travel as $n parameters. Dynamic identifiers are allowed only in reviewed files whose
// interpolated names are module constants, never request input.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SQL_START = '(?:SELECT|INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|WITH|REVOKE|GRANT|ALTER|CREATE)';
// Reviewed: the dedicated-database migrator interpolates only its own constants (ledger table name,
// CREATE/ALTER verb), never user or request data; role passwords go through format(%L).
const INTERPOLATION_ALLOWED = ['dedicated-db-migrator.js'];
// Reviewed: reports-store interpolates only the numeric module constant LIMIT (arithmetic on a
// literal, e.g. LIMIT + 1); client-portal-read-store concatenates the module-constant SELECT prefix
// baseSelect (a const built only from string literals inside the store factory) with literal clauses. Both are verified to be constants by the test below.
const CONSTANT_ONLY = { 'reports-store.js': { interpolation: ['LIMIT'] }, 'client-portal-read-store.js': { concat: ['baseSelect'] } };

function sourceFiles() {
  const out = ['app.js'];
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter((n) => n.endsWith('.js'))) out.push(`src/${f}`);
  return out;
}

// Returns problems for one file's text.
function auditSql(file, text, { allowInterpolation = false, allowConcat = false } = {}) {
  const problems = [];
  if (!allowInterpolation) {
    const tpl = new RegExp('`\\s*' + SQL_START + '\\b[^`]*\\$\\{', 'i');
    if (tpl.test(text)) problems.push(`${file}: interpolation inside a template-literal SQL statement`);
  }
  // 'SELECT ... ' + variable
  const lit = new RegExp('([\'"])\\s*' + SQL_START + '\\b[^\'"]*\\1\\s*\\+\\s*(?![\'"`])\\S', 'i');
  if (!allowConcat && lit.test(text)) problems.push(`${file}: SQL literal concatenated with a non-literal`);
  // variable + ' WHERE ...'
  const tail = /[A-Za-z0-9_)\]]\s*\+\s*(['"])\s*(?:WHERE|AND|OR|ORDER\s+BY|LIMIT|FROM|SET|JOIN|VALUES)\b/i;
  if (!allowConcat && tail.test(text)) problems.push(`${file}: variable concatenated into a SQL clause`);
  return problems;
}

test('src/ builds no SQL from data (values go through $n parameters)', () => {
  const problems = [];
  for (const file of sourceFiles()) {
    const base = path.basename(file);
    const c = CONSTANT_ONLY[base] || {};
    problems.push(...auditSql(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), {
      allowInterpolation: INTERPOLATION_ALLOWED.includes(base) || Boolean(c.interpolation),
      allowConcat: Boolean(c.concat),
    }));
  }
  assert.deepEqual(problems, []);
});

test('reviewed interpolation file only interpolates module constants', () => {
  const text = fs.readFileSync(path.join(ROOT, 'src', 'dedicated-db-migrator.js'), 'utf8');
  const names = new Set([...text.matchAll(/\$\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/g)].map((m) => m[1]));
  for (const name of names) {
    // Each interpolated name must be declared as a const in the module (not a function argument).
    assert.match(text, new RegExp(`const\\s+${name}\\s*=`), `${name} is interpolated but not a module constant`);
  }
});

test('constant-only exceptions are real module constants and nothing else is interpolated', () => {
  const reports = fs.readFileSync(path.join(ROOT, 'src', 'reports-store.js'), 'utf8');
  assert.match(reports, /^const LIMIT = \d+;/m);
  const names = new Set([...reports.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1].trim()));
  for (const expr of names) assert.match(expr, /^LIMIT( [*+] \d+)*$/, `unexpected interpolation: ${expr}`);
  const portal = fs.readFileSync(path.join(ROOT, 'src', 'client-portal-read-store.js'), 'utf8');
  assert.match(portal, /^\s*const baseSelect\s*=\s*['"]/m, 'baseSelect must be a const built from a string literal');
  assert.ok(!/baseSelect\s*=[^=]/.test(portal.replace(/const baseSelect\s*=/, '')), 'baseSelect must not be reassigned');
});

test('detector is not vacuous', () => {
  assert.ok(auditSql('x', 'db.query(`SELECT * FROM t WHERE a=${id}`)').length >= 1);
  assert.ok(auditSql('x', "db.query('SELECT * FROM t WHERE a=' + id)").length >= 1);
  assert.ok(auditSql('x', "const q = base + ' WHERE a=1';").length >= 1);
  assert.deepEqual(auditSql('x', "db.query('SELECT * FROM t '+\n 'WHERE a=$1', [id])"), []);
  assert.deepEqual(auditSql('x', 'db.query(`SELECT 1 FROM t WHERE a=$1`, [id])'), []);
  assert.deepEqual(auditSql('x', 'db.query(`SELECT 1 FROM ${LEDGER}`)', { allowInterpolation: true }), []);
});
