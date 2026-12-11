'use strict';

// Static guard over db/*.sql (text heuristics; no database, no network). Locked migrations are never
// rewritten: this only reads them. Any exception must be added to an allowlist with a written reason.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DB = path.join(__dirname, '..', 'db');

function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
}

// Balanced-parenthesis scan so one-line and multi-line definitions are both read in full.
function createTables(sql) {
  const clean = stripSqlComments(sql);
  const tables = [];
  const re = /CREATE TABLE(?:\s+IF NOT EXISTS)?\s+([a-z_.]+)\s*\(/g;
  let m;
  while ((m = re.exec(clean))) {
    let depth = 1;
    let i = re.lastIndex;
    while (i < clean.length && depth > 0) {
      if (clean[i] === '(') depth += 1;
      else if (clean[i] === ')') depth -= 1;
      i += 1;
    }
    tables.push({ name: m[1], body: clean.slice(re.lastIndex, i - 1) });
  }
  return tables;
}

// Returns problems for one migration's SQL text.
function auditMigration(file, sql) {
  const clean = stripSqlComments(sql);
  const problems = [];
  for (const t of createTables(sql)) {
    if (!/\bbusiness_id\b/.test(t.body)) problems.push(`${file}: table ${t.name} has no business_id`);
  }
  if (/\bDROP\s+(TABLE|COLUMN|SCHEMA|DATABASE)\b/i.test(clean)) problems.push(`${file}: destructive DROP`);
  if (/\bTRUNCATE\b/i.test(clean)) problems.push(`${file}: TRUNCATE`);
  if (/\bDELETE\s+FROM\b/i.test(clean)) problems.push(`${file}: DELETE FROM in migration`);
  if (/ON DELETE\s+(CASCADE|SET NULL|SET DEFAULT)/i.test(clean)) problems.push(`${file}: cascading/nulling foreign key`);
  if (/\b(DISABLE\s+TRIGGER|DISABLE\s+ROW\s+LEVEL)/i.test(clean)) problems.push(`${file}: disables a trigger or RLS`);
  if (/\b(float4|float8|real|double\s+precision|money)\b/i.test(clean)) problems.push(`${file}: floating-point or money column type`);
  if (/\bGRANT\b/i.test(clean)) problems.push(`${file}: GRANT inside a migration (belongs to ops/runtime-db-grants.sql)`);
  // Every SECURITY DEFINER function must pin its search_path.
  for (const m of clean.matchAll(/CREATE(?:\s+OR\s+REPLACE)?\s+FUNCTION[\s\S]*?\$\$/g)) {
    if (/SECURITY\s+DEFINER/i.test(m[0]) && !/SET\s+search_path\s*=/i.test(m[0])) problems.push(`${file}: SECURITY DEFINER function without SET search_path`);
  }
  return problems;
}

const files = fs.readdirSync(DB).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();

test('migrations are present and numbered', () => {
  assert.ok(files.length >= 60, `expected at least 60 migrations, found ${files.length}`);
});

test('every migration is tenant-scoped, non-destructive, integer-money and definer-safe', () => {
  const problems = [];
  for (const file of files) problems.push(...auditMigration(file, fs.readFileSync(path.join(DB, file), 'utf8')));
  assert.deepEqual(problems, []);
});

test('table detector finds the tenant tables (not vacuous on real migrations)', () => {
  let total = 0;
  for (const file of files) total += createTables(fs.readFileSync(path.join(DB, file), 'utf8')).length;
  assert.ok(total >= 58, `expected at least 58 tables, found ${total}`);
});

test('detectors flag bad SQL and accept good SQL', () => {
  const bad = [
    'CREATE TABLE t (\n  id uuid\n);',
    'CREATE TABLE one_line (id uuid PRIMARY KEY, name text CHECK(length(name)>0));',
    'DROP TABLE t;',
    'TRUNCATE t;',
    'CREATE TABLE t (\n  business_id text,\n  a numeric REFERENCES x(id) ON DELETE CASCADE,\n  p double precision\n);',
    'CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN END $$;',
    'GRANT SELECT ON t TO r;',
  ];
  for (const sql of bad) assert.ok(auditMigration('bad.sql', sql).length >= 1, sql);
  const good = 'CREATE TABLE t (\n  business_id text NOT NULL,\n  amount_cents bigint\n);\nCREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$ BEGIN END $$;';
  assert.deepEqual(auditMigration('good.sql', good), []);
  assert.deepEqual(auditMigration('one.sql', 'CREATE TABLE t (id uuid, business_id text NOT NULL CHECK(length(business_id)>0));'), []);
  // Comments mentioning forbidden words are ignored.
  assert.deepEqual(auditMigration('c.sql', '-- DROP TABLE x; GRANT y\nCREATE TABLE t (\n  business_id text\n);'), []);
});
