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

function normalizeFunctionIdentifier(identifier) {
  if (identifier.startsWith('"') && identifier.endsWith('"')) {
    return identifier.slice(1, -1).replace(/""/g, '"');
  }
  return identifier.toLowerCase();
}

function findSecurityDefinerFunctions(migrations) {
  const definitions = [];
  const declaration = /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+((?:"(?:[^"]|"")+"|[a-z_][a-z0-9_]*)(?:\s*\.\s*(?:"(?:[^"]|"")+"|[a-z_][a-z0-9_]*))?)\s*\(/gi;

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

      const nameParts = match[1].split(/\s*\.\s*/).map(normalizeFunctionIdentifier);
      const name = nameParts[nameParts.length - 1];
      definitions.push({
        file: migration.file,
        qualifiedName: nameParts.join('.'),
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

function findViewInvokerTransitions(migrations, viewName) {
  const name = escapeRegExp(viewName);
  const transitions = [];

  for (let fileIndex = 0; fileIndex < migrations.length; fileIndex += 1) {
    const sql = migrations[fileIndex].sql;
    const createPattern = new RegExp('\\bCREATE\\s+(?:OR\\s+REPLACE\\s+)?VIEW\\s+(?:public\\.)?' + name + '\\b[\\s\\S]*?;', 'gi');
    const alterPattern = new RegExp('\\bALTER\\s+VIEW\\s+(?:public\\.)?' + name + '\\b[\\s\\S]*?;', 'gi');

    for (const match of sql.matchAll(createPattern)) {
      transitions.push({
        fileIndex,
        position: match.index,
        securityInvoker: /\bsecurity_invoker\s*=\s*true\b/i.test(match[0]),
      });
    }

    for (const match of sql.matchAll(alterPattern)) {
      const set = /\bSET\s*\([^)]*\bsecurity_invoker\s*=\s*([^,\s)]+)[^)]*\)/i.exec(match[0]);
      if (set) {
        transitions.push({
          fileIndex,
          position: match.index,
          securityInvoker: set[1].toLowerCase() === 'true',
        });
      } else if (/\bRESET\s*\([^)]*\bsecurity_invoker\b[^)]*\)/i.test(match[0])) {
        transitions.push({ fileIndex, position: match.index, securityInvoker: false });
      }
    }
  }

  return transitions.sort((left, right) => left.fileIndex - right.fileIndex || left.position - right.position);
}

function firstRlsActivation(migrations) {
  const events = [];
  for (let fileIndex = 0; fileIndex < migrations.length; fileIndex += 1) {
    const pattern = /\b(?:ENABLE|FORCE)\s+ROW\s+LEVEL\s+SECURITY\b|\bCREATE\s+POLICY\b/gi;
    for (const match of migrations[fileIndex].sql.matchAll(pattern)) {
      events.push({ fileIndex, position: match.index, file: migrations[fileIndex].file });
    }
  }
  events.sort((left, right) => left.fileIndex - right.fileIndex || left.position - right.position);
  return events[0] || null;
}

function isViewInvokerSafeBeforeRls(migrations, viewName) {
  const firstRls = firstRlsActivation(migrations);
  if (!firstRls) return null;

  const transitions = findViewInvokerTransitions(migrations, viewName).filter(item =>
    item.fileIndex < firstRls.fileIndex ||
    (item.fileIndex === firstRls.fileIndex && item.position < firstRls.position)
  );
  return transitions.length ? transitions[transitions.length - 1].securityInvoker : false;
}

function hasTenantContextGuardBeforeFirstRead(body) {
  const begin = /\bBEGIN\b/i.exec(body);
  const firstRead = /\b(?:SELECT|PERFORM|EXECUTE)\b/i.exec(body);
  // Migration 061 uses a direct comparison as the first statement. Accept
  // only this fail-closed form, including its fixed, non-disclosing error.
  const inlineGuard = /\bBEGIN\s+IF\s+NULLIF\(current_setting\('app\.business_id',\s*true\),\s*''\)\s+IS DISTINCT FROM NEW\.business_id THEN\s+RAISE EXCEPTION 'tenant context required'\s+USING ERRCODE\s*=\s*'42501';\s+END IF;/i.exec(body);
  if (inlineGuard && begin && firstRead && inlineGuard.index === begin.index &&
      inlineGuard.index + inlineGuard[0].length <= firstRead.index) return true;
  const declaration = /\btenant_context\s+text\s*;/i.exec(body);
  const assignment = /\btenant_context\s*:=?\s*NULLIF\s*\(\s*current_setting\s*\(\s*'app\.business_id'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*;/i.exec(body);
  const guard = /\bIF\s+tenant_context\s+IS\s+NULL\s+OR\s+NEW\.business_id\s+IS\s+DISTINCT\s+FROM\s+tenant_context\s+THEN\b/i.exec(body);
  const raise = /\bRAISE\s+EXCEPTION\b[\s\S]{0,240}?\bUSING\s+ERRCODE\s*=\s*'42501'/i.exec(body);

  return Boolean(
    begin &&
    firstRead &&
    declaration && declaration.index < begin.index &&
    assignment && assignment.index > begin.index && assignment.index < firstRead.index &&
    guard && guard.index > assignment.index && guard.index < firstRead.index &&
    raise && raise.index > guard.index && raise.index < firstRead.index &&
    !/NEW\.business_id|tenant_context/i.test(raise[0])
  );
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

test('the locked migration inventory covers the reviewed 001–060 baseline without untracked SQL files', () => {
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
  const lockedFiles = lock.migrations.map(item => item.file).sort();
  const actualFiles = fs.readdirSync(DB)
    .filter(file => /^\d{3}_.*\.sql$/i.test(file))
    .sort();
  const prefixes = actualFiles.map(file => file.slice(0, 3));
  const highest = Math.max(...prefixes.map(Number));

  assert.ok(lock.lockedThrough >= 60, 'migration lock must include the reviewed 001–060 baseline');
  assert.equal(lock.lockedThrough, highest, 'lockedThrough must match the highest checked-in migration');
  assert.equal(lock.migrations.length, actualFiles.length, 'every SQL migration must be represented exactly once in the lock');
  assert.equal(new Set(prefixes).size, prefixes.length, 'migration sequence numbers must be unique');
  assert.deepEqual(actualFiles, lockedFiles, 'db/ migration files must match the integrity lock exactly');

  for (let number = 1; number <= lock.lockedThrough; number += 1) {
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

  const appliedVerifier = fs.readFileSync(path.join(ROOT, 'scripts', 'verify-applied-migrations.js'), 'utf8');
  assert.match(appliedVerifier, /const LEDGER\s*=\s*'facturations_schema_migrations'/,
    'the applied-migration verifier must identify the dedicated migration ledger');
  assert.match(appliedVerifier, /FROM ONLY public\.facturations_schema_migrations ORDER BY sequence LIMIT \$1/i,
    'the applied-migration verifier must read the complete ordered ledger plus one overflow row');
  assert.equal(grantStatementsForObject(statements, 'facturations_schema_migrations').length, 0,
    'the migration ledger must remain unavailable to the application runtime role');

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
  const opsGrants = stripSqlComments(fs.readFileSync(OPS_GRANTS, 'utf8'));
  const grantStatements = findGrantStatements(opsGrants);

  const declarations = findSecurityDefinerFunctions(migrations);
  const actualNames = [...new Set(declarations.map(item => item.name))].sort();
  const expectedNames = Object.keys(DEFINER_FUNCTIONS).sort();
  assert.deepEqual(actualNames, expectedNames, 'every SECURITY DEFINER function name, including parameterized declarations, requires explicit review');

  for (const [name, expected] of Object.entries(DEFINER_FUNCTIONS)) {
    const history = declarations.filter(item => item.name === name);
    assert.ok(history.length > 0, name + ' must have a SECURITY DEFINER declaration');
    assert.equal(history[0].file, DEFINER_REPLACEMENT_MIGRATION, name + ' must first become SECURITY DEFINER in migration 051');

    for (const definition of history) {
      const migration = byFile.get(definition.file);
      assert.equal(definition.qualifiedName, 'public.' + name, name + ' must be schema-qualified');
      assert.match(definition.header, /\bRETURNS\s+trigger\b/i, name + ' must remain a trigger function');
      assert.match(definition.header, /\bLANGUAGE\s+plpgsql\b/i, name + ' must remain PL/pgSQL');
      assert.match(definition.header, /\bSET\s+search_path\s*=\s*pg_catalog\s*,\s*public\b/i,
        name + ' must keep the reviewed search_path allowlist');
      assert.doesNotMatch(definition.header, /\bSET\s+(?:row_security|role|session_replication_role)\b/i,
        name + ' must not silently alter row-security or role context');
      assert.ok(definition.body.length > 0, name + ' must have a reviewable dollar-quoted body');
      assert.match(definition.body, /\bFOR\s+KEY\s+SHARE\b/i, name + ' must retain its source-row locking guard');
      assert.doesNotMatch(definition.body, /\b(?:EXECUTE|INSERT|UPDATE|DELETE|TRUNCATE|COPY)\b/i,
        name + ' must not contain dynamic SQL or data mutations');

      for (const predicate of expected.requiredTenantPredicates) {
        assert.match(definition.body, predicate, name + ' is missing a reviewed tenant/business_id predicate: ' + predicate);
      }

      const relationMatches = [...definition.body.matchAll(/\b(?:FROM|JOIN)\s+([a-z_][a-z0-9_$.]*)/gi)];
      const relations = relationMatches
        .filter(match => !isNonRelationFromExpression(definition.body, match))
        .map(match => match[1].toLowerCase());
      assert.ok(relations.length > 0, name + ' should contain reviewed relation references');
      assert.ok(relations.every(relation => relation.startsWith('public.') || relation.startsWith('pg_catalog.')),
        name + ' contains an unqualified relation reference: ' + relations.join(', '));

      const revoke = new RegExp('\\bREVOKE\\s+ALL(?:\\s+PRIVILEGES)?\\s+ON\\s+FUNCTION\\s+public\\.' + escapeRegExp(name) + '\\s*\\(\\s*\\)\\s+FROM\\s+PUBLIC\\b', 'i');
      assert.match(migration.sql, revoke, name + ' must revoke all privileges from PUBLIC in every definition migration');

      const directGrant = new RegExp('\\bGRANT\\s+(?:ALL(?:\\s+PRIVILEGES)?|EXECUTE)\\s+ON\\s+FUNCTION\\s+(?:public\\.)?' + escapeRegExp(name) + '\\s*\\(', 'i');
      assert.doesNotMatch(allSql, directGrant, name + ' must not receive a direct migration GRANT');
      assert.equal(grantStatements.filter(statement => new RegExp('\\b' + escapeRegExp(name) + '\\b', 'i').test(statement.objects)).length, 0,
        name + ' must not receive a direct runtime GRANT');
    }

    const triggerMigrations = migrations.filter(item => new RegExp('\\bEXECUTE\\s+FUNCTION\\s+(?:public\\.)?' + escapeRegExp(name) + '\\s*\\(\\s*\\)', 'i').test(item.sql));
    assert.equal(triggerMigrations.length, 1, name + ' must have exactly one trigger attachment');
    assert.equal(triggerMigrations[0].file, expected.file,
      name + ' must remain attached to its original guard trigger migration');
  }
});

test('future RLS activation requires a transaction-local tenant-context guard before SECURITY DEFINER trigger reads', () => {
  const migrations = readMigrations();
  if (!firstRlsActivation(migrations)) return;

  const latest = new Map();
  for (const definition of findSecurityDefinerFunctions(migrations)) latest.set(definition.name, definition);

  for (const name of Object.keys(DEFINER_FUNCTIONS)) {
    const definition = latest.get(name);
    assert.ok(definition, name + ' must have a current SECURITY DEFINER definition before RLS activation');
    assert.equal(hasTenantContextGuardBeforeFirstRead(definition.body), true,
      name + ' must validate transaction-local app.business_id against NEW.business_id before any privileged read');
  }
});

test('tenant-context guard parser accepts a fail-closed pre-read check and rejects late or weak checks', () => {
  const valid = [
    'DECLARE tenant_context text;',
    'BEGIN',
    "  tenant_context := NULLIF(current_setting('app.business_id', true), '');",
    '  IF tenant_context IS NULL OR NEW.business_id IS DISTINCT FROM tenant_context THEN',
    "    RAISE EXCEPTION 'tenant context mismatch' USING ERRCODE = '42501';",
    '  END IF;',
    '  SELECT 1;',
    'END;',
  ].join('\n');

  const late = [
    'DECLARE tenant_context text;',
    'BEGIN',
    '  SELECT 1;',
    "  tenant_context := NULLIF(current_setting('app.business_id', true), '');",
    '  IF tenant_context IS NULL OR NEW.business_id IS DISTINCT FROM tenant_context THEN',
    "    RAISE EXCEPTION 'tenant context mismatch' USING ERRCODE = '42501';",
    '  END IF;',
    'END;',
  ].join('\n');

  const weak = [
    'DECLARE tenant_context text;',
    'BEGIN',
    "  tenant_context := NULLIF(current_setting('app.business_id', true), '');",
    '  IF tenant_context IS NULL OR NEW.business_id IS DISTINCT FROM tenant_context THEN',
    "    RAISE EXCEPTION 'tenant mismatch' USING ERRCODE = '23514';",
    '  END IF;',
    '  SELECT 1;',
    'END;',
  ].join('\n');

  const inline = `BEGIN
    IF NULLIF(current_setting('app.business_id', true), '') IS DISTINCT FROM NEW.business_id THEN
      RAISE EXCEPTION 'tenant context required' USING ERRCODE='42501';
    END IF;
    SELECT 1;
  END;`;
  assert.equal(hasTenantContextGuardBeforeFirstRead(inline), true);
  for (const invalid of [
    inline.replace('BEGIN', 'BEGIN PERFORM 1;'),
    inline.replace('IS DISTINCT FROM', '<>'),
    inline.replace('42501', '23514'),
    inline.replace('app.business_id', 'app.other'),
    inline.replace('tenant context required', 'tenant %'),
  ]) assert.equal(hasTenantContextGuardBeforeFirstRead(invalid), false);
  assert.equal(hasTenantContextGuardBeforeFirstRead(valid), true);
  assert.equal(hasTenantContextGuardBeforeFirstRead(late), false);
  assert.equal(hasTenantContextGuardBeforeFirstRead(weak), false);
});

test('future RLS activation evaluates effective summary-view invoker options across additive migrations', () => {
  const migrations = readMigrations();
  if (!firstRlsActivation(migrations)) return;

  for (const viewName of SUMMARY_VIEWS) {
    assert.equal(isViewInvokerSafeBeforeRls(migrations, viewName), true,
      viewName + ' must be security_invoker=true in an additive migration before the first RLS policy/activation');
  }
});

test('summary-view invoker scanner accepts additive ALTER VIEW and rejects late or reset options', () => {
  const safeFixture = [
    { file: '021_view.sql', sql: 'CREATE OR REPLACE VIEW public.fixture_summary AS SELECT 1;' },
    { file: '061_invoker.sql', sql: 'ALTER VIEW public.fixture_summary SET (security_invoker = true);' },
    { file: '062_rls.sql', sql: 'CREATE POLICY fixture_policy ON public.fixture_table USING (true);' },
  ];
  assert.equal(isViewInvokerSafeBeforeRls(safeFixture, 'fixture_summary'), true);

  const lateFixture = [
    safeFixture[0],
    safeFixture[2],
    safeFixture[1],
  ];
  assert.equal(isViewInvokerSafeBeforeRls(lateFixture, 'fixture_summary'), false);

  const resetFixture = [
    ...safeFixture.slice(0, 2),
    { file: '061_reset.sql', sql: 'ALTER VIEW public.fixture_summary RESET (security_invoker, security_barrier);' },
    safeFixture[2],
  ];
  assert.equal(isViewInvokerSafeBeforeRls(resetFixture, 'fixture_summary'), false);
});

test('SECURITY DEFINER declaration scanning handles nested arguments and quoted function identifiers', () => {
  const fixtureSql = [
    'CREATE OR REPLACE FUNCTION public.synthetic_guard(',
    '  p_amount numeric(12, 2),',
    '  p_metadata jsonb DEFAULT \'{"note":"parentheses (are data)"}\'::jsonb',
    ') RETURNS integer LANGUAGE plpgsql SECURITY DEFINER',
    'SET search_path = pg_catalog, public AS $synthetic$',
    'BEGIN RETURN 1; END;',
    '$synthetic$;',
    'CREATE FUNCTION public."SyntheticUnsafe"(p_value text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $quoted$ SELECT p_value $quoted$;',
  ].join('\n');
  const fixture = [{
    file: 'synthetic-function-signature-fixture.sql',
    sql: stripSqlComments(fixtureSql),
  }];

  const found = findSecurityDefinerFunctions(fixture);
  assert.equal(found.length, 2, 'parameterized and quoted SECURITY DEFINER functions must be discovered');
  assert.equal(found[0].name, 'synthetic_guard');
  assert.equal(found[1].name, 'SyntheticUnsafe');
  assert.equal(found[1].qualifiedName, 'public.SyntheticUnsafe');
  assert.match(found[0].header, /\bSECURITY\s+DEFINER\b/i);
  assert.match(found[0].body, /\bRETURN\s+1\b/i);
});
