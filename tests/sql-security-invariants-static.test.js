'use strict';

// Source-only guard for the summary-view and SECURITY DEFINER findings in issue #319.
// This does not connect to PostgreSQL and cannot prove live owners, ACLs or reloptions.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DB = path.join(ROOT, 'db');
const OPS_GRANTS = path.join(ROOT, 'ops', 'runtime-db-grants.sql');
const LOCK = path.join(DB, 'migration-integrity-lock.json');

const VIEW_MIGRATIONS = {
  facturations_email_provider_evidence_summary: '021_email_evidence_summary_view.sql',
  facturations_payment_evidence_summary: '024_payment_evidence_summary.sql',
};

const DEFINER_FUNCTIONS = {
  facturations_validate_issued_invoice_provenance: '041_issued_invoice_provenance_guard.sql',
  facturations_validate_issued_invoice_document_integrity: '042_issued_invoice_document_integrity.sql',
  facturations_validate_qualified_document_integrity: '043_issuer_and_qualified_pdf_integrity.sql',
};

const DEFINER_REPLACEMENT_MIGRATION = '051_runtime_issuance_security_definer_guards.sql';

function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^()|[\]{}\\$]/g, '\\$&');
}

function readMigrations() {
  const files = fs.readdirSync(DB).filter(file => /^\d{3}_.*\.sql$/.test(file)).sort();
  return files.map(file => ({
    file,
    sql: stripSqlComments(fs.readFileSync(path.join(DB, file), 'utf8')),
  }));
}

function getInvokerSafePosition(sql, viewName) {
  const name = escapeRegExp(viewName);
  const patterns = [
    new RegExp('\\bALTER\\s+VIEW\\s+(?:public\\.)?' + name + '\\s+SET\\s*\\([^)]*\\bsecurity_invoker\\s*=\\s*true\\b[^)]*\\)', 'i'),
    new RegExp('\\bCREATE\\s+(?:OR\\s+REPLACE\\s+)?VIEW\\s+(?:public\\.)?' + name + '\\s+WITH\\s*\\([^)]*\\bsecurity_invoker\\s*=\\s*true\\b[^)]*\\)', 'i'),
  ];
  const positions = patterns.map(pattern => pattern.exec(sql)?.index ?? -1).filter(index => index >= 0);
  return positions.length ? Math.min(...positions) : -1;
}

function getRlsActivationPositions(sql) {
  const pattern = /\b(?:CREATE\s+POLICY\b|(?:ENABLE|FORCE)\s+ROW\s+LEVEL\s+SECURITY\b)/gi;
  return [...sql.matchAll(pattern)].map(match => match.index);
}

function hasSelectGrantForView(sql, viewName) {
  const grants = [...sql.matchAll(/\bGRANT\s+SELECT\s+ON([\s\S]*?)\s+TO\s+[^;]+;/gi)];
  return grants.some(match => new RegExp('\\b' + escapeRegExp(viewName) + '\\b', 'i').test(match[1]));
}

function findSecurityDefinerFunctions(migrations) {
  const definitions = [];
  const pattern = /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([a-z_][a-z0-9_.]*)\s*\(\s*\)([\s\S]*?)\bAS\s+\$\$([\s\S]*?)\$\$\s*;/gi;

  for (const migration of migrations) {
    for (const match of migration.sql.matchAll(pattern)) {
      if (!/\bSECURITY\s+DEFINER\b/i.test(match[2])) continue;
      definitions.push({
        file: migration.file,
        qualifiedName: match[1].toLowerCase(),
        name: match[1].split('.').pop().toLowerCase(),
        header: match[2],
        body: match[3],
      });
    }
  }

  return definitions;
}

function isBefore(left, right) {
  return left.fileIndex < right.fileIndex || (left.fileIndex === right.fileIndex && left.position < right.position);
}

function isNonRelationFromExpression(body, match) {
  const prefix = body.slice(Math.max(0, match.index - 40), match.index);
  if (/\\bDISTINCT\\s+$/i.test(prefix)) return true;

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

test('the locked migration inventory includes the reviewed 001–060 baseline', () => {
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
  const lockedFiles = new Set(lock.migrations.map(item => item.file));
  assert.ok(lock.lockedThrough >= 60, 'expected lock through at least 060, found ' + lock.lockedThrough);

  for (let number = 1; number <= 60; number += 1) {
    const prefix = String(number).padStart(3, '0');
    const file = lock.migrations.find(item => item.file.startsWith(prefix + '_'))?.file;
    assert.ok(file, 'migration ' + prefix + ' is missing from the integrity lock');
    assert.ok(lockedFiles.has(file), 'migration ' + file + ' is not locked');
    assert.ok(fs.existsSync(path.join(DB, file)), 'locked migration ' + file + ' is missing from db/');
  }
});

test('runtime-readable summary views retain tenant keys and cannot precede RLS with owner-context security', () => {
  const migrations = readMigrations();
  const byFile = new Map(migrations.map(item => [item.file, item]));
  const opsGrants = stripSqlComments(fs.readFileSync(OPS_GRANTS, 'utf8'));
  const rlsEvents = [];

  for (let fileIndex = 0; fileIndex < migrations.length; fileIndex += 1) {
    for (const position of getRlsActivationPositions(migrations[fileIndex].sql)) {
      rlsEvents.push({ fileIndex, file: migrations[fileIndex].file, position });
    }
  }
  rlsEvents.sort((a, b) => a.fileIndex - b.fileIndex || a.position - b.position);
  const firstRlsEvent = rlsEvents[0] || null;

  for (const [viewName, migrationFile] of Object.entries(VIEW_MIGRATIONS)) {
    const migration = byFile.get(migrationFile);
    assert.ok(migration, migrationFile + ' is missing');
    assert.match(migration.sql, new RegExp('\\bCREATE\\s+OR\\s+REPLACE\\s+VIEW\\s+(?:public\\.)?' + escapeRegExp(viewName) + '\\b', 'i'));

    if (viewName === 'facturations_email_provider_evidence_summary') {
      assert.match(migration.sql, /\bGROUP\s+BY\s+business_id\s*,/i, 'email summary must keep business_id in its grouping key');
    } else {
      assert.match(migration.sql, /\bON\s+e\.business_id\s*=\s*i\.business_id\b/i, 'payment summary join must include business_id');
      assert.match(migration.sql, /\bGROUP\s+BY\s+i\.business_id\s*,/i, 'payment summary must keep business_id in its grouping key');
    }

    const runtimeCanSelect = hasSelectGrantForView(opsGrants, viewName);
    if (runtimeCanSelect && firstRlsEvent) {
      let safeLocation = null;
      for (let fileIndex = 0; fileIndex < migrations.length; fileIndex += 1) {
        const position = getInvokerSafePosition(migrations[fileIndex].sql, viewName);
        if (position >= 0) {
          safeLocation = { fileIndex, file: migrations[fileIndex].file, position };
          break;
        }
      }
      assert.ok(safeLocation, viewName + ' is runtime-readable but has no security_invoker=true remediation before RLS');
      assert.ok(isBefore(safeLocation, firstRlsEvent), viewName + ' must become security_invoker=true before the first RLS policy/activation');
    }
  }
});

test('the three migration-051 SECURITY DEFINER guards remain narrowly scoped and trigger-only', () => {
  const migrations = readMigrations();
  const byFile = new Map(migrations.map(item => [item.file, item]));
  const allSql = migrations.map(item => item.sql).join('\n');
  const migration051 = byFile.get(DEFINER_REPLACEMENT_MIGRATION);
  const opsGrants = stripSqlComments(fs.readFileSync(OPS_GRANTS, 'utf8'));
  assert.ok(migration051, DEFINER_REPLACEMENT_MIGRATION + ' is missing');

  const definitions = findSecurityDefinerFunctions(migrations);
  const actualNames = definitions.map(item => item.name).sort();
  const expectedNames = Object.keys(DEFINER_FUNCTIONS).sort();
  assert.deepEqual(actualNames, expectedNames, 'the SECURITY DEFINER allowlist changed; require explicit review');

  assert.match(opsGrants, /\bREVOKE\s+CREATE\s+ON\s+SCHEMA\s+public\s+FROM\s+PUBLIC\b/i,
    'the operator grant script must revoke public-schema CREATE from PUBLIC');

  for (const definition of definitions) {
    assert.equal(definition.file, DEFINER_REPLACEMENT_MIGRATION, definition.name + ' must be replaced only in migration 051');
    assert.equal(definition.qualifiedName, 'public.' + definition.name, definition.name + ' must be schema-qualified');
    assert.match(definition.header, /\bRETURNS\s+trigger\b/i, definition.name + ' must remain a trigger function');
    assert.match(definition.header, /\bLANGUAGE\s+plpgsql\b/i, definition.name + ' must remain PL/pgSQL');
    assert.match(definition.header, /\bSET\s+search_path\s*=\s*pg_catalog\s*,\s*public\b/i,
      definition.name + ' must keep the reviewed search_path allowlist');

    const relationMatches = [...definition.body.matchAll(/\\b(?:FROM|JOIN)\\s+([a-z_][a-z0-9_$.]*)/gi)];
    const relations = relationMatches
      .filter(match => !isNonRelationFromExpression(definition.body, match))
      .map(match => match[1].toLowerCase());
    assert.ok(relations.length > 0, definition.name + ' should contain reviewed relation references');
    assert.ok(relations.every(name => name.startsWith('public.') || name.startsWith('pg_catalog.')),
      definition.name + ' contains an unqualified relation reference: ' + relations.join(', '));

    const revoke = new RegExp('\\bREVOKE\\s+ALL(?:\\s+PRIVILEGES)?\\s+ON\\s+FUNCTION\\s+public\\.' + escapeRegExp(definition.name) + '\\s*\\(\\s*\\)\\s+FROM\\s+PUBLIC\\b', 'i');
    assert.match(migration051.sql, revoke, definition.name + ' must revoke all privileges from PUBLIC');

    const grant = new RegExp('\\bGRANT\\s+(?:ALL(?:\\s+PRIVILEGES)?|EXECUTE)\\s+ON\\s+FUNCTION\\s+(?:public\\.)?' + escapeRegExp(definition.name) + '\\s*\\(', 'i');
    assert.doesNotMatch(allSql, grant, definition.name + ' must not receive a direct migration GRANT');
    assert.doesNotMatch(opsGrants, grant, definition.name + ' must not receive a direct runtime GRANT');

    const triggerMigrations = migrations.filter(item => new RegExp('\\bEXECUTE\\s+FUNCTION\\s+(?:public\\.)?' + escapeRegExp(definition.name) + '\\s*\\(\\s*\\)', 'i').test(item.sql));
    assert.equal(triggerMigrations.length, 1, definition.name + ' must have exactly one trigger attachment');
    assert.equal(triggerMigrations[0].file, DEFINER_FUNCTIONS[definition.name],
      definition.name + ' must remain attached to its original guard trigger migration');
  }
});
