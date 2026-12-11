'use strict';
// Garde statique : les droits d'exécution (ops/runtime-db-grants.sql) sont listés table par table ; toute table
// créée par une migration verrouillée doit y être nommée, sinon le rôle d'exécution échouerait en production
// après ops:prepare-db. Sans base. Ne prouve pas les droits exacts (SELECT/INSERT/UPDATE) : voir check:runtime-db.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const grants = fs.readFileSync(path.join(root, 'ops', 'runtime-db-grants.sql'), 'utf8').toLowerCase();
const created = (sql) => [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z_0-9]+)/gi)].map((m) => m[1].toLowerCase());
const missing = (tables, g) => [...new Set(tables)].filter((t) => !new RegExp(`\\b${t}\\b`).test(g));

test('toute table des migrations verrouillées figure dans les droits d\'exécution', () => {
  const tables = fs.readdirSync(path.join(root, 'db')).filter((f) => /^\d{3}_.*\.sql$/.test(f))
    .flatMap((f) => created(fs.readFileSync(path.join(root, 'db', f), 'utf8')));
  assert.ok(new Set(tables).size >= 58, `tables détectées: ${new Set(tables).size}`);
  assert.deepEqual(missing(tables, grants), []);
});
test('le détecteur n\'est pas vacueux', () => {
  assert.deepEqual(created('CREATE TABLE IF NOT EXISTS public.abc_1 (id int); create table def (x int);'), ['abc_1', 'def']);
  assert.deepEqual(missing(['abc_1', 'zzz_unknown'], 'grant select on abc_1 to r;'), ['zzz_unknown']);
});
test('le fichier de droits ne crée aucun rôle et ne contient aucun mot de passe', () => {
  assert.doesNotMatch(grants, /create\s+(role|user)|password\s+'/);
});
