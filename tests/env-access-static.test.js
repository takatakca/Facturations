'use strict';
// Accès à l'environnement : le code d'exécution (app.js + src/) ne lit process.env que par une liste écrite
// d'endroits connus ; jamais de sérialisation ni de journalisation de process.env, jamais de transmission
// intégrale à un processus enfant (seul PATH est passé à l'OCR). Analyse statique, ne prouve pas la production.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const files = ['app.js', ...fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f)];
// fichier -> nombre exact d'occurrences de `process.env` autorisées
const ALLOWED = { 'src/config.js': 3, 'src/postgres-runtime-security.js': 1, 'src/receipt-ocr.js': 1, 'app.js': 2 };
// Optionnel : introduit par le brouillon #255 (identifiant de build dans /health) ; absent de main tant que non fusionné.
const OPTIONAL = { 'src/build-info.js': 1 };
const count = (t) => (t.match(/process\.env/g) || []).length;
const risky = (t) => [
  /JSON\.stringify\(\s*process\.env/, /console\.\w+\([^)]*process\.env/, /\.\.\.\s*process\.env/,
  /Object\.(keys|entries|values|assign)\(\s*process\.env/, /env:\s*process\.env\b(?!\.)/, /env:\s*\{\s*\.\.\./,
].filter((re) => re.test(t)).map(String);

test('process.env n\'est lu que dans les fichiers et les nombres autorisés', () => {
  const found = {};
  for (const f of files) { const n = count(fs.readFileSync(path.join(root, f), 'utf8')); if (n) found[f] = n; }
  for (const [f, n] of Object.entries(OPTIONAL)) if (found[f] === n) delete found[f];
  assert.deepEqual(found, ALLOWED);
});

test('aucune sérialisation, journalisation, propagation intégrale de process.env', () => {
  for (const f of files) assert.deepEqual(risky(fs.readFileSync(path.join(root, f), 'utf8')), [], f);
});

test('le processus enfant de l\'OCR ne reçoit que PATH', () => {
  const t = fs.readFileSync(path.join(root, 'src/receipt-ocr.js'), 'utf8');
  assert.match(t, /env:\s*\{\s*PATH:\s*process\.env\.PATH/);
});

test('le détecteur n\'est pas vacueux', () => {
  assert.equal(count('process.env.A process.env'), 2);
  assert.equal(risky('JSON.stringify(process.env)').length, 1);
  assert.equal(risky('console.log("x", process.env)').length, 1);
  assert.equal(risky('spawn(c, a, { env: process.env })').length, 1);
  assert.equal(risky('x = { ...process.env }').length, 1);
  assert.equal(risky('const k = process.env.PORT').length, 0);
});
