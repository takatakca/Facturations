'use strict';

// Complementary source-only guard for issue #319.
// PR #318 owns the RLS/invoker-safe activation gate. This file checks
// migration inventory, exact runtime view grants, and trigger-function boundaries.
// It never connects to PostgreSQL and cannot prove live owners, ACLs or reloptions.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DB = path.join(ROOT, 'db');
const OPS_GRANTS = path.join(ROOT, 'ops', 'runtime-db-grants.sql');
const LOCK = path.join(DB, 'migration-integrity-lock.json');

const SUMMARY_VIEWS = [
  'facturations_email_provider_evidence_summary',
  'facturations_payment_evidence_summary',
];

const DEFINER_FUNCTIONS = {
  facturations_validate_issued_invoice_provenance: {
    file: '041_issued_invoice_provenance_guard.sql',
    requiredTenantPredicates: [
      /\bt\.business_id\s*=\s*NEW\.business_id\b/i,
      /\ba\.business_id\s*=\s*t\.business_id\b/i,
      /\bd\.business_id\s*=\s*t\.business_id\b/i,
      /\bbusiness_id\s*=\s*NEW\.business_id\b/i,
    ],
  },
  facturations_validate_issued_invoice_document_integrity: {
    file: '042_issued_invoice_document_integrity.sql',
    requiredTenantPredicates: [
      /\bbusiness_id\s*=\s*NEW\.business_id\b/i,
      /\bid\s*=\s*NEW\.issued_invoice_id\b/i,
    ],
  },
  facturations_validate_qualified_document_integrity: {
    file: '043_issuer_and_qualified_pdf_integrity.sql',
    requiredTenantPredicates: [
      /\bb\.business_id\s*=\s*NEW\.business_id\b/i,
      /\bd\.business_id\s*=\s*b\.business_id\b/i,
      /\bp\.business_id\s*=\s*b\.business_id\b/i,
      /\bi\.business_id\s*=\s*b\.business_id\b/i,
    ],
  },
};

const DEFINER_REPLACEMENT_MIGRATION = '051_runtime_issuance_security_definer_guards.sql';

function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^()|[\]{}\\$]/g, '\\$&');
}

function readMigrations() {
  const files = fs.readdirSync(DB).filter(file => /^\d{3}_.*\.sql$/i.test(file)).sort();
  return files.map(file => ({
    file,
    sql: stripSqlComments(fs.readFileSync(path.join(DB, file), 'utf8')),
  }));
}

function findSignatureClose(sql, openIndex) {
  let depth = 0;
  let quote = null;

  for (let index = openIndex; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];

    if (quote) {
      if (character === quote) {
        if (next === quote) {
          index += 1;
        } else {
          quote = null;
        }
      } else if (character === '\\' && quote === "'") {
        index += 1;
      }
      continue;
    }

    if (character === "'" || character === '"') {
      quote = character;
    } else if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  return -1;
}

function parseFunctionBody(afterAs) {
  const source = afterAs.trimStart();
  const delimiterMatch = /^(\$[a-z_][a-z0-9_]*\$|\$\$)/i.exec(source);
  if (!delimiterMatch) return '';

  const delimiter = delimiterMatch[1];
  const bodyStart = delimiterMatch[0].length;
  const bodyEnd = source.indexOf(delimiter, bodyStart);
  return bodyEnd < 0 ? '' : source.slice(bodyStart, bodyEnd);
}

function findSecurityDefinerFunctions(migrations) {
  const definitions = [];
  const declaration = /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([a-z_][a-z0-9_.]*)\s*\(/gi;

  for (const migration of migrations) {
    for (const match of migration.sql.matchAll(declaration)) {
      const openIndex = match.index + match[0].lastIndexOf('(');
      const closeIndex = findSignatureClose(migration.sql, openIndex);
      if (closeIndex < 0) continue;

      const tail = migration.sql.slice(closeIndex + 1);
      const asMatch = /\bAS\b/i.exec(tail);
      if (!asMatch) continue;

      const header = tail.slice(0, asMatch.index);
      if (!/\bSECURITY\s+DEFINER\b/i.test(header)) continue;

      const name = match[1].split('.').pop().toLowerCase();
      definitions.push({
        file: migration.file,
        qualifiedName: match[1].toLowerCase(),
        name,
        header,
        body: parseFunctionBody(tail.slice(asMatch.index + asMatch[0].length)),
      });
    }
  }

  return definitions;
}

function findGrantStatements(sql) {
  const pattern = /\bGRANT\s+([a-z,\s]+?)\s+ON\s+([\s\S]*?)\s+TO\s+([^;]+);/gi;
  return [...sql.matchAll(pattern)].map(match => ({
    privileges: match[1].trim().replace(/\s+/g, ' ').toUpperCase(),
    objects: match[2].trim(),
    grantees: match[3].trim(),
  }));
}

function grantStatementsForObject(statements, objectName) {
  const name = escapeRegExp(objectName);
  const objectPattern = new RegExp('(?:^|[,\\s])' + name + '(?=$|[,\\s])', 'i');
  return statements.filter(statement => objectPattern.test(statement.objects));
}

function isNonRelationFromExpression(body, match) {
  const prefix = body.slice(Math.max(0, match.index - 40), match.index);
  if (/\bDISTINCT\s+$/i.test(prefix)) return true;

  const lowerBody = body.toLowerCase();
  const substringStart = lowerBody.lastIndexOf('substring(', match.index);
  if (substringStart < 0) return false;

  let depth = 0;
  for (let index = substringStart; index < match.index; index += 1) {
    if (body[index] === '(') depth += 1;
    else if (body[index] === ')') depth -= 1;
  }
  return depth > 0;
}

test('the locked migration inventory is exactly the reviewed 001–060 baseline', () => {
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
  const lockedFiles = lock.migrations.map(item => item.file).sort();
  const actualFiles = fs.readdirSync(DB)
    .filter(file => /^\d{3}_.*\.sql$/i.test(file))
    .sort();

  assert.equal(lock.lockedThrough, 60, 'migration lock must remain at reviewed boundary 060');
  assert.equal(lock.migrations.length, 60, 'exactly 60 migrations must be locked');
  assert.deepEqual(actualFiles, lockedFiles, 'db/ migration files must match the integrity lock exactly');

  for (let number = 1; number <= 60; number += 1) {
    const prefix = String(number).padStart(3, '0');
    const file = lock.migrations.find(item => item.file.startsWith(prefix + '_'))?.file;
    assert.ok(file, 'migration ' + prefix + ' is missing from the integrity lock');
    assert.ok(fs.existsSync(path.join(DB, file)), 'locked migration ' + file + ' is missing from db/');
  }
});

test('runtime summary-view SELECT grants are restricted to the parameterized runtime role', () => {
  const opsGrants = stripSqlComments(fs.readFileSync(OPS_GRANTS, 'utf8'));
  const statements = findGrantStatements(opsGrants);

  assert.match(opsGrants, /\bREVOKE\s+CREATE\s+ON\s+SCHEMA\s+public\s+FROM\s+PUBLIC\b/i,
    'PUBLIC must not retain CREATE on schema public');
  assert.match(opsGrants, /\bREVOKE\s+ALL\s+PRIVILEGES\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\s+FROM\s+:"runtime_role"\s*;/i,
    'runtime table privileges must start from a deny-all baseline');
  assert.match(opsGrants, /\bGRANT\s+USAGE\s+ON\s+SCHEMA\s+public\s+TO\s+:"runtime_role"\s*;/i,
    'runtime schema access must be explicitly limited to USAGE');

  for (const viewName of SUMMARY_VIEWS) {
    const grants = grantStatementsForObject(statements, viewName);
    assert.equal(grants.length, 1, viewName + ' must have exactly one explicit GRANT statement');
    assert.equal(grants[0].privileges, 'SELECT', viewName + ' must be read-only for the runtime role');
    assert.equal(grants[0].grantees, ':"runtime_role"', viewName + ' must not be granted to PUBLIC or a hard-coded role');
  }

  assert.doesNotMatch(opsGrants, /\bGRANT\s+(?:EXECUTE|ALL(?:\s+PRIVILEGES)?)\s+ON\s+(?:ALL\s+)?FUNCTIONS?\b/i,
    'runtime grants must not enable direct function execution');
});

test('only the three reviewed trigger guards are SECURITY DEFINER and remain tenant-scoped read-only functions', () => {
  const migrations = readMigrations();
  const byFile = new Map(migrations.map(item => [item.file, item]));
  const allSql = migrations.map(item => item.sql).join('\n');
  const migration051 = byFile.get(DEFINER_REPLACEMENT_MIGRATION);
  const opsGrants = stripSqlComments(fs.readFileSync(OPS_GRANTS, 'utf8'));
  const grantStatements = findGrantStatements(opsGrants);

  assert.ok(migration051, DEFINER_REPLACEMENT_MIGRATION + ' is missing');

  const definitions = findSecurityDefinerFunctions(migrations);
  const actualNames = definitions.map(item => item.name).sort();
  const expectedNames = Object.keys(DEFINER_FUNCTIONS).sort();
  assert.deepEqual(actualNames, expectedNames, 'every SECURITY DEFINER declaration, including parameterized functions, requires explicit review');

  for (const definition of definitions) {
    const expected = DEFINER_FUNCTIONS[definition.name];
    assert.ok(expected, definition.name + ' is not in the reviewed allowlist');
    assert.equal(definition.file, DEFINER_REPLACEMENT_MIGRATION, definition.name + ' must be replaced only in migration 051');
    assert.equal(definition.qualifiedName, 'public.' + definition.name, definition.name + ' must be schema-qualified');
    assert.match(definition.header, /\bRETURNS\s+trigger\b/i, definition.name + ' must remain a trigger function');
    assert.match(definition.header, /\bLANGUAGE\s+plpgsql\b/i, definition.name + ' must remain PL/pgSQL');
    assert.match(definition.header, /\bSET\s+search_path\s*=\s*pg_catalog\s*,\s*public\b/i,
      definition.name + ' must keep the reviewed search_path allowlist');
    assert.doesNotMatch(definition.header, /\bSET\s+(?:row_security|role|session_replication_role)\b/i,
      definition.name + ' must not silently alter row-security or role context');
    assert.ok(definition.body.length > 0, definition.name + ' must have a reviewable dollar-quoted body');
    assert.match(definition.body, /\bFOR\s+KEY\s+SHARE\b/i, definition.name + ' must retain its source-row locking guard');
    assert.doesNotMatch(definition.body, /\b(?:EXECUTE|INSERT|UPDATE|DELETE|TRUNCATE|COPY)\b/i,
      definition.name + ' must not contain dynamic SQL or data mutations');

    for (const predicate of expected.requiredTenantPredicates) {
      assert.match(definition.body, predicate, definition.name + ' is missing a reviewed tenant/business_id predicate: ' + predicate);
    }

    const relationMatches = [...definition.body.matchAll(/\b(?:FROM|JOIN)\s+([a-z_][a-z0-9_$.]*)/gi)];
    const relations = relationMatches
      .filter(match => !isNonRelationFromExpression(definition.body, match))
      .map(match => match[1].toLowerCase());
    assert.ok(relations.length > 0, definition.name + ' should contain reviewed relation references');
    assert.ok(relations.every(name => name.startsWith('public.') || name.startsWith('pg_catalog.')),
      definition.name + ' contains an unqualified relation reference: ' + relations.join(', '));

    const revoke = new RegExp('\\bREVOKE\\s+ALL(?:\\s+PRIVILEGES)?\\s+ON\\s+FUNCTION\\s+public\\.' + escapeRegExp(definition.name) + '\\s*\\(\\s*\\)\\s+FROM\\s+PUBLIC\\b', 'i');
    assert.match(migration051.sql, revoke, definition.name + ' must revoke all privileges from PUBLIC');

    const directGrant = new RegExp('\\bGRANT\\s+(?:ALL(?:\\s+PRIVILEGES)?|EXECUTE)\\s+ON\\s+FUNCTION\\s+(?:public\\.)?' + escapeRegExp(definition.name) + '\\s*\\(', 'i');
    assert.doesNotMatch(allSql, directGrant, definition.name + ' must not receive a direct migration GRANT');
    assert.equal(grantStatements.filter(statement => new RegExp('\\b' + escapeRegExp(definition.name) + '\\b', 'i').test(statement.objects)).length, 0,
      definition.name + ' must not receive a direct runtime GRANT');

    const triggerMigrations = migrations.filter(item => new RegExp('\\bEXECUTE\\s+FUNCTION\\s+(?:public\\.)?' + escapeRegExp(definition.name) + '\\s*\\(\\s*\\)', 'i').test(item.sql));
    assert.equal(triggerMigrations.length, 1, definition.name + ' must have exactly one trigger attachment');
    assert.equal(triggerMigrations[0].file, expected.file,
      definition.name + ' must remain attached to its original guard trigger migration');
  }
});

test('SECURITY DEFINER declaration scanning handles nested and quoted parameter signatures', () => {
  const fixtureSql = [
    'CREATE OR REPLACE FUNCTION public.synthetic_guard(',
    '  p_amount numeric(12, 2),',
    '  p_metadata jsonb DEFAULT \\'{"note":"parentheses (are data)"}\\'::jsonb',
    ') RETURNS integer LANGUAGE plpgsql SECURITY DEFINER',
    'SET search_path = pg_catalog, public AS $synthetic$',
    'BEGIN RETURN 1; END;',
    '$synthetic$;',
  ].join('\n');
  const fixture = [{
    file: 'synthetic-function-signature-fixture.sql',
    sql: stripSqlComments(fixtureSql),
  }];

  const found = findSecurityDefinerFunctions(fixture);
  assert.equal(found.length, 1, 'parameterized SECURITY DEFINER function must be discovered');
  assert.equal(found[0].name, 'synthetic_guard');
  assert.match(found[0].header, /\bSECURITY\s+DEFINER\b/i);
  assert.match(found[0].body, /\bRETURN\s+1\b/i);
});
