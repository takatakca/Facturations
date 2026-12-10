'use strict';

// Static tenant-isolation guard (preparation for any future multi-business work, see
// docs/CADRAGE_TROIS_CHANTIERS_2026-12-12.md). It reads db/*.sql to find every table carrying a
// business_id column, then scans every SQL string literal in src/ that names such a table: each must
// also mention business_id. It is a heuristic, not a proof: queries assembled from several literals,
// helper-built SQL and database-side checks are not covered. Real isolation is still tested per store.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

// Reviewed exceptions: file -> reason. Adding one needs a written justification.
const ALLOWED = Object.freeze({
  'readiness-probe.js': 'SELECT 1 ... LIMIT 0 privilege probe across tables; reads no row and returns no data',
});

function tenantTables() {
  const tables = new Set();
  for (const file of fs.readdirSync(path.join(ROOT, 'db')).filter((f) => f.endsWith('.sql'))) {
    const sql = fs.readFileSync(path.join(ROOT, 'db', file), 'utf8');
    const re = /CREATE TABLE(?: IF NOT EXISTS)?\s+([a-z_0-9]+)\s*\(([\s\S]*?)\n?\);/gi;
    let m;
    while ((m = re.exec(sql))) if (/\bbusiness_id\b/.test(m[2])) tables.add(m[1]);
  }
  return tables;
}

function unscopedStatements(source, tables) {
  const found = [];
  const re = /(["'`])((?:\\.|(?!\1)[^\\])*?)\1/gs;
  let m;
  while ((m = re.exec(source))) {
    const q = m[2];
    if (q.length < 20 || !/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM)\b/i.test(q)) continue;
    const used = [...tables].filter((t) => new RegExp(`\\b${t}\\b`).test(q));
    if (used.length && !/business_id/i.test(q)) found.push({ tables: used, sql: q.replace(/\s+/g, ' ').slice(0, 120) });
  }
  return found;
}

test('the scanner itself detects an unscoped query on a tenant table (not vacuous)', () => {
  const tables = new Set(['invoice_customers']);
  assert.equal(unscopedStatements("pool.query('SELECT id,name FROM invoice_customers WHERE id=$1',[id])", tables).length, 1);
  assert.equal(unscopedStatements("pool.query('SELECT id FROM invoice_customers WHERE business_id=$1 AND id=$2',[b,id])", tables).length, 0);
  assert.equal(unscopedStatements("const label = 'invoice_customers';", tables).length, 0);
});

test('tenant tables are discovered from the migrations', () => {
  const tables = tenantTables();
  assert.ok(tables.size >= 50, `expected the tenant tables from db/, got ${tables.size}`);
  for (const name of ['invoice_customers', 'invoice_drafts', 'facturations_issued_invoices', 'facturations_quotes']) assert.ok(tables.has(name), name);
});

test('every SQL literal in src/ that names a tenant table is business-scoped (reviewed exceptions only)', () => {
  const tables = tenantTables();
  const offenders = [];
  for (const file of fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js'))) {
    const hits = unscopedStatements(fs.readFileSync(path.join(ROOT, 'src', file), 'utf8'), tables);
    if (hits.length && !Object.hasOwn(ALLOWED, file)) offenders.push(...hits.map((h) => `${file}: ${h.tables.join(',')} :: ${h.sql}`));
  }
  assert.deepEqual(offenders, [], `SQL without business_id on a tenant table:\n${offenders.join('\n')}`);
});

test('exceptions stay reviewed: each allowed file still exists and still needs its exception', () => {
  const tables = tenantTables();
  for (const file of Object.keys(ALLOWED)) {
    const target = path.join(ROOT, 'src', file);
    assert.ok(fs.existsSync(target), `${file} no longer exists: remove the exception`);
    assert.ok(unscopedStatements(fs.readFileSync(target, 'utf8'), tables).length > 0, `${file} no longer needs an exception: remove it`);
  }
});
