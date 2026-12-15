'use strict';
// Garde statique de dérive documentaire : (1) tout `npm run <script>` cité dans README/AGENTS/docs existe dans
// package.json ; (2) tout chemin de fichier du dépôt cité (scripts/, ops/, src/, db/, tests/, workflows) existe.
// Les docs d'exploitation citent ces commandes : une commande fantôme ferait échouer un opérateur en direct.
// Sans base, sans réseau. Ne vérifie pas que la commande FAIT ce que la doc dit.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const scripts = require('../package.json').scripts;
const docs = ['README.md', 'AGENTS.md', ...fs.readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)]
  .filter((f) => fs.existsSync(path.join(root, f)));

const npmRuns = (t) => [...t.matchAll(/npm run ([a-z0-9:_-]+)/gi)].map((m) => m[1]);
const paths = (t) => [...t.matchAll(/(?<![A-Za-z0-9_.\/-])((?:scripts|ops|src|db|tests|\.github\/workflows)\/[A-Za-z0-9_.\/-]*[A-Za-z0-9_])(?=[^A-Za-z0-9_-]|$)/g)].map((m) => m[1].replace(/\.$/, ''));

test('les commandes npm run citées existent dans package.json', () => {
  const missing = [];
  let seen = 0;
  for (const f of docs) for (const s of npmRuns(fs.readFileSync(path.join(root, f), 'utf8'))) { seen += 1; if (!scripts[s]) missing.push(`${f}: npm run ${s}`); }
  assert.ok(seen >= 50, `références npm run: ${seen}`);
  assert.deepEqual([...new Set(missing)], []);
});

test('les chemins de fichiers cités existent', () => {
  const missing = [];
  let seen = 0;
  for (const f of docs) {
    for (const p of paths(fs.readFileSync(path.join(root, f), 'utf8'))) {
      if (/[*<>{}$]/.test(p) || !/\.[a-z]+$/.test(p)) continue; // motifs, gabarits et dossiers : hors portée
      seen += 1;
      if (!fs.existsSync(path.join(root, p))) missing.push(`${f}: ${p}`);
    }
  }
  assert.ok(seen >= 150, `chemins cités: ${seen}`);
  assert.deepEqual([...new Set(missing)], []);
});

test('le détecteur n\'est pas vacueux', () => {
  assert.deepEqual(npmRuns('lancer `npm run ops:prepare-db -- --x` puis npm run fantome'), ['ops:prepare-db', 'fantome']);
  assert.ok(!scripts.fantome);
  assert.deepEqual(paths('voir scripts/a.js, db/x.json. et `ops/y.sql`'), ['scripts/a.js', 'db/x.json', 'ops/y.sql']);
  assert.ok(!fs.existsSync(path.join(root, 'scripts/fantome-inexistant.js')));
});
