'use strict';

// PostgreSQL requires UPDATE privilege to take FOR SHARE / FOR UPDATE row locks.
// The runtime role has UPDATE only on UPDATE_TABLES (ops/runtime-db-grants.sql),
// so a row lock on any other (append-only) table fails in production with
// "permission denied" even though it passes under the owner role used by CI.
// This static check keeps every locking query inside the granted tables.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { UPDATE_TABLES, NO_RUNTIME_TABLES } = require('../scripts/verify-runtime-db-privileges');

const SRC = join(__dirname, '..', 'src');
const TABLE = /(?:FROM|JOIN)\s+((?:facturations_|invoice_)[a-z0-9_]+)(?:\s+AS)?(?:\s+([a-z][a-z0-9_]*))?/giu;
const RESERVED = new Set(['join', 'on', 'where', 'left', 'inner', 'for', 'order', 'group', 'limit']);

function lockedTables(statement) {
  const lock = /FOR\s+(?:NO\s+KEY\s+)?(?:SHARE|UPDATE)(?:\s+OF\s+([a-z0-9_,\s]+?))?\s*(?:`|'|$)/iu.exec(statement);
  if (!lock) return [];
  const aliases = new Map();
  for (const [, table, alias] of statement.matchAll(TABLE)) {
    aliases.set(table, table);
    if (alias && !RESERVED.has(alias.toLowerCase())) aliases.set(alias, table);
  }
  const targets = lock[1] ? lock[1].split(',').map(item => item.trim()) : [...new Set(aliases.values())];
  return targets.map(name => aliases.get(name) || name);
}

test('every row lock in src/ targets a table the runtime role may UPDATE', () => {
  let found = 0;
  for (const file of readdirSync(SRC).filter(name => name.endsWith('.js'))) {
    const source = readFileSync(join(SRC, file), 'utf8');
    const statements = source.match(/(?:`[^`]*`|'[^']*')/gu) || [];
    for (const statement of statements) {
      if (!/\bFOR\s+(?:NO\s+KEY\s+)?(?:SHARE|UPDATE)\b/iu.test(statement)) continue;
      for (const table of lockedTables(statement)) {
        // Operator-only ceremony tables (MFA recovery) are never touched by the runtime role.
        if (NO_RUNTIME_TABLES.has(table)) continue;
        found += 1;
        assert.ok(UPDATE_TABLES.has(table), `${file}: row lock on ${table} needs UPDATE privilege the runtime role lacks`);
      }
    }
  }
  // Threshold lowered: the inert row locks were removed (see
  // docs/PRODUCTION-CHECKLIST.md, fixed defect 1), leaving 4 locking
  // queries over UPDATE-granted tables. The smoke check only guards
  // that the scan still finds the remaining locks; the per-table
  // UPDATE assertion above is the substantive check.
  assert.ok(found > 0, 'the scan must actually find the locking queries');
});
